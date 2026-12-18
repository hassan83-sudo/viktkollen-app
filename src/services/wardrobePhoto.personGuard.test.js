import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  assertNoPersonInImage: vi.fn(),
  createProfilePhotoFromFile: vi.fn(),
  isWardrobePhoto: vi.fn(),
}))

vi.mock('./imageSafety/localPersonDetection.js', () => ({
  assertNoPersonInImage: mocks.assertNoPersonInImage,
}))
vi.mock('./profilePhotoStorage.js', () => ({
  createProfilePhotoFromFile: mocks.createProfilePhotoFromFile,
}))
vi.mock('./wardrobeStorage.js', () => ({
  isWardrobePhoto: mocks.isWardrobePhoto,
}))

const { createWardrobePhoto } = await import('./wardrobePhoto.js')

const file = new File(['photo'], 'shirt.jpg', { type: 'image/jpeg' })

describe('Digital garderob: människospärr före lokal lagring', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.assertNoPersonInImage.mockResolvedValue(undefined)
    mocks.createProfilePhotoFromFile.mockResolvedValue('data:image/jpeg;base64,photo')
    mocks.isWardrobePhoto.mockReturnValue(true)
  })

  it('kontrollerar bilden innan den bearbetas och sparas', async () => {
    await expect(createWardrobePhoto(file)).resolves.toBe('data:image/jpeg;base64,photo')
    expect(mocks.assertNoPersonInImage).toHaveBeenCalledWith(file, { subject: 'garment' })
    expect(mocks.assertNoPersonInImage.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.createProfilePhotoFromFile.mock.invocationCallOrder[0])
  })

  it.each([
    ['person-detected', 'Bilden innehåller en människa. Välj en bild utan människor.'],
    ['check-unavailable', 'Bilden kunde inte kontrolleras för människor på den här enheten och skickades därför inte.'],
  ])('sparar ingenting vid %s', async (code, message) => {
    const error = Object.assign(new Error(message), { code })
    mocks.assertNoPersonInImage.mockRejectedValue(error)

    await expect(createWardrobePhoto(file)).rejects.toBe(error)
    expect(mocks.createProfilePhotoFromFile).not.toHaveBeenCalled()
    expect(mocks.isWardrobePhoto).not.toHaveBeenCalled()
  })
})
