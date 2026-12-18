import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import SmartCameraHub from './SmartCameraHub.jsx'
import { getFeatureFlags } from '../../featureRegistry.js'

describe('SmartCameraHub', () => {
  it('shows nature scan together with existing customer modes', () => {
    const html = renderToStaticMarkup(
      <SmartCameraHub flags={getFeatureFlags()} onSelectMode={() => {}} />,
    )
    expect(html).toContain('Nature scan')
    expect(html).toContain('Kläder &amp; stil')
    expect(html).toContain('Packning')
    expect(html).toContain('Checklistor')
    expect(html).not.toContain('Har jag glömt något?')
    expect(html).not.toContain('Kolla mig')
    expect(html).not.toContain('Family')
    expect(html).not.toContain('Walkie')
  })

  it('keeps nature scan visible without Eyes, Mouth or Memory', () => {
    const html = renderToStaticMarkup(
      <SmartCameraHub
        flags={getFeatureFlags({ eyes: false, memory: false, mouth: false })}
        onSelectMode={() => {}}
      />,
    )
    expect(html).toContain('Nature scan')
    expect(html).not.toContain('Ögon')
    expect(html).not.toContain('Mun')
    expect(html).not.toContain('Vad har jag med mig?')
  })
})
