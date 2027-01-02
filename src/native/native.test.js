// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appLinkOrigin, isNativeApp, nativePlatform, nativeWebOrigin, usesNativeCamera } from './platform.js'
import { installNativeApiRouting, nativeApiUrl, withAbort } from './nativeApi.js'
import { NATIVE_CAMERA_DENIED_MESSAGE, openNativeCamera, takeNativePhoto } from './nativeCamera.js'
import { openNativeCaptureInput } from '../features/shared/camera/cameraLifecycle.js'

// The real plugin is native; in tests the camera never answers.
vi.mock('@capacitor/camera', () => ({
  Camera: { takePhoto: () => new Promise(() => {}), checkPermissions: async () => ({ camera: 'granted' }) },
}))

const capacitor = (platform) => ({ isNativePlatform: () => platform !== 'web', getPlatform: () => platform })
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  delete window.Capacitor
  document.body.innerHTML = ''
})

describe('platform', () => {
  it('is the web in a browser, where Capacitor is absent', () => {
    expect(nativePlatform()).toBe('web')
    expect(isNativeApp()).toBe(false)
    expect(usesNativeCamera()).toBe(false)
    expect(nativePlatform({ Capacitor: capacitor('web') })).toBe('web')
    expect(nativePlatform({ Capacitor: { isNativePlatform: () => { throw new Error('bridge') } } })).toBe('web')
  })

  it('uses the native camera in the iOS app only; Android is prepared but not on', () => {
    expect(usesNativeCamera({ Capacitor: capacitor('ios') })).toBe(true)
    expect(isNativeApp({ Capacitor: capacitor('android') })).toBe(true)
    expect(usesNativeCamera({ Capacitor: capacitor('android') })).toBe(false)
  })

  it('links from the app point at the deployed site; on the web at this page', () => {
    expect(nativeWebOrigin({})).toBe('https://infoonthego.vercel.app')
    expect(nativeWebOrigin({ VITE_NATIVE_WEB_ORIGIN: 'https://example.test/' })).toBe('https://example.test')
    expect(appLinkOrigin({ Capacitor: capacitor('ios'), location: { origin: 'capacitor://localhost' } })).toBe('https://infoonthego.vercel.app')
    expect(appLinkOrigin({ location: { origin: 'https://preview.example' } })).toBe('https://preview.example')
  })
})

describe('/api in the installed app', () => {
  const webOrigin = 'https://infoonthego.vercel.app'

  it('rewrites only /api paths', () => {
    expect(nativeApiUrl('/api/nature-scan', { webOrigin })).toBe(`${webOrigin}/api/nature-scan`)
    expect(nativeApiUrl('/api/billing/quota?x=1', { webOrigin })).toBe(`${webOrigin}/api/billing/quota?x=1`)
    expect(nativeApiUrl('capacitor://localhost/api/bug-monitor', { appOrigin: 'capacitor://localhost', webOrigin })).toBe(`${webOrigin}/api/bug-monitor`)
    expect(nativeApiUrl('/guides/step-1.webp', { webOrigin })).toBe('')
    expect(nativeApiUrl('/apiary', { webOrigin })).toBe('')
    expect(nativeApiUrl('//evil.example/api/x', { webOrigin })).toBe('')
    expect(nativeApiUrl('https://abc.supabase.co/rest/v1/x', { webOrigin })).toBe('')
  })

  it('leaves fetch alone in a browser', () => {
    const fetch = vi.fn()
    const win = { fetch, location: { origin: 'https://infoonthego.vercel.app' }, Request }
    expect(installNativeApiRouting(win, { webOrigin })).toBe(false)
    expect(win.fetch).toBe(fetch)
  })

  it('sends /api to the deployed site inside the iOS app, and nothing else', async () => {
    const fetch = vi.fn(async () => ({ ok: true }))
    const win = { fetch, location: { origin: 'capacitor://localhost' }, Request, Capacitor: capacitor('ios') }
    expect(installNativeApiRouting(win, { webOrigin })).toBe(true)
    expect(installNativeApiRouting(win, { webOrigin })).toBe(false)
    await win.fetch('/api/nature-scan', { method: 'POST' })
    await win.fetch('/app-version.json')
    await win.fetch(new Request('capacitor://localhost/api/billing/quota', { headers: { Authorization: 'Bearer t' } }))
    expect(fetch.mock.calls[0][0]).toBe(`${webOrigin}/api/nature-scan`)
    expect(fetch.mock.calls[0][1]).toEqual({ method: 'POST' })
    expect(fetch.mock.calls[1][0]).toBe('/app-version.json')
    const request = fetch.mock.calls[2][0]
    expect(request.url).toBe(`${webOrigin}/api/billing/quota`)
    expect(request.headers.get('Authorization')).toBe('Bearer t')
  })

  it('keeps abort and time limits: an aborted request rejects with AbortError at once', async () => {
    let finish
    const slow = new Promise((resolve) => { finish = resolve })
    const controller = new AbortController()
    const routed = withAbort(slow, controller.signal)
    controller.abort()
    await expect(routed).rejects.toMatchObject({ name: 'AbortError' })
    finish({ ok: true })
    const already = new AbortController()
    already.abort()
    await expect(withAbort(Promise.resolve({ ok: true }), already.signal)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(withAbort(Promise.resolve('answer'), new AbortController().signal)).resolves.toBe('answer')
  })
})

describe('native camera', () => {
  function plugin({ takePhoto, camera = 'granted' }) {
    return async () => ({ Camera: { takePhoto, checkPermissions: async () => ({ camera }) } })
  }

  it('returns the photo as an ordinary File, without saving it to the library', async () => {
    const takePhoto = vi.fn(async () => ({ webPath: 'capacitor://localhost/_capacitor_file_/photo.jpg', format: 'jpeg' }))
    const fetchImpl = vi.fn(async () => ({ ok: true, blob: async () => new Blob(['jpg'], { type: 'image/jpeg' }) }))
    const { file, reason } = await takeNativePhoto({ loadPlugin: plugin({ takePhoto }), fetchImpl, now: () => 7 })
    expect(reason).toBe('')
    expect(file).toBeInstanceOf(File)
    expect(file.name).toBe('photo-7.jpg')
    expect(file.type).toBe('image/jpeg')
    expect(takePhoto).toHaveBeenCalledWith(expect.objectContaining({ saveToGallery: false, correctOrientation: true, editable: 'no' }))
    expect(fetchImpl).toHaveBeenCalledWith('capacitor://localhost/_capacitor_file_/photo.jpg')
  })

  it('tells cancelled, denied and failed apart, and never rejects', async () => {
    const cancel = vi.fn(async () => { throw new Error('User cancelled taking the photo') })
    expect(await takeNativePhoto({ loadPlugin: plugin({ takePhoto: cancel }) })).toEqual({ file: null, reason: 'cancelled' })
    expect(await takeNativePhoto({ loadPlugin: plugin({ takePhoto: cancel, camera: 'denied' }) })).toEqual({ file: null, reason: 'denied' })
    const broken = vi.fn(async () => { throw new Error('OS-PLUG-CAMR-0003') })
    expect(await takeNativePhoto({ loadPlugin: plugin({ takePhoto: broken }) })).toEqual({ file: null, reason: 'failed' })
    expect(await takeNativePhoto({ loadPlugin: async () => { throw new Error('no plugin') } })).toEqual({ file: null, reason: 'failed' })
    const noPath = vi.fn(async () => ({ format: 'jpeg' }))
    expect(await takeNativePhoto({ loadPlugin: plugin({ takePhoto: noPath }) })).toEqual({ file: null, reason: 'failed' })
  })

  it('hands over a photo, calls nothing on close, explains a refused permission and stops after cleanup', async () => {
    const photo = new File(['x'], 'p.jpg', { type: 'image/jpeg' })
    const onFile = vi.fn()
    const onClose = vi.fn()
    const alertImpl = vi.fn()
    openNativeCamera({ onFile, onClose, alertImpl, take: async () => ({ file: photo, reason: '' }) })
    await flush()
    expect(onFile).toHaveBeenCalledWith(photo)

    openNativeCamera({ onFile, onClose, alertImpl, take: async () => ({ file: null, reason: 'cancelled' }) })
    await flush()
    expect(onFile).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalledWith('cancelled')
    expect(alertImpl).not.toHaveBeenCalled()

    openNativeCamera({ onFile, alertImpl, take: async () => ({ file: null, reason: 'denied' }) })
    await flush()
    expect(alertImpl).toHaveBeenCalledWith(NATIVE_CAMERA_DENIED_MESSAGE)

    const session = openNativeCamera({ onFile, alertImpl, take: async () => ({ file: photo, reason: '' }) })
    session.cleanup()
    await flush()
    expect(onFile).toHaveBeenCalledTimes(1)
  })
})

describe('shared camera opener', () => {
  it('keeps the browser file input on the web', () => {
    const session = openNativeCaptureInput({ onFile: () => {}, nativeCamera: false })
    expect(session.input).toBeInstanceOf(HTMLInputElement)
    expect(document.querySelector('input[type="file"][capture="environment"]')).toBe(session.input)
    session.cleanup()
    expect(document.querySelector('input[type="file"]')).toBeNull()
  })

  it('adds no file input in the iOS app: the native camera takes the photo', () => {
    window.Capacitor = capacitor('ios')
    const session = openNativeCaptureInput({ onFile: () => {} })
    expect(session.input).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    session.cleanup()
  })
})
