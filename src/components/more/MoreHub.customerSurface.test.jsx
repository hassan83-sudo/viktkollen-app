import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import MoreHub from './MoreHub.jsx'
import { visibleMoreHubFolders } from '../../services/customerSurface.js'

describe('More hub customer surface', () => {
  it('hides extra folders for ordinary customers and keeps billing settings', () => {
    const html = renderToStaticMarkup(
      <MoreHub
        folders={visibleMoreHubFolders(false)}
        isAuthenticated
        syncStatus={{ online: true, statusCode: 'synced', statusLabel: 'Synkad' }}
        onOpen={() => {}}
      />,
    )
    expect(html).toContain('Inställningar')
    expect(html).not.toContain('>Mat<')
    expect(html).not.toContain('AI Coach')
    expect(html).not.toContain('Djurvärlden')
    expect(html).not.toContain('Testa Viktkollen')
    expect(html).not.toContain('Ekonomi')
  })

  it('shows the full folder list for an administrator', () => {
    const html = renderToStaticMarkup(
      <MoreHub
        folders={visibleMoreHubFolders(true)}
        isAuthenticated
        syncStatus={{ online: true, statusCode: 'synced', statusLabel: 'Synkad' }}
        onOpen={() => {}}
      />,
    )
    expect(html).toContain('AI Coach')
    expect(html).toContain('Djurvärlden')
    expect(html).toContain('Testa Viktkollen')
  })
})
