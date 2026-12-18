// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import WardrobeGarmentForm from './WardrobeGarmentForm.jsx'

const createWardrobePhoto = vi.hoisted(() => vi.fn())
vi.mock('../../../services/wardrobePhoto.js', () => ({ createWardrobePhoto }))

describe('WardrobeGarmentForm människospärr', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it.each([
    ['person-detected', 'Bilden innehåller en människa. Välj en bild utan människor.'],
    ['check-unavailable', 'Bilden kunde inte kontrolleras för människor på den här enheten och skickades därför inte. Försök igen, eller använd en annan webbläsare.'],
  ])('visar spärrens meddelande vid %s', async (code, message) => {
    createWardrobePhoto.mockRejectedValue(Object.assign(new Error(message), { code }))
    const { container } = render(<WardrobeGarmentForm onAdd={vi.fn()} />)
    const input = container.querySelector('input[type="file"]')

    fireEvent.change(input, { target: { files: [new File(['photo'], 'shirt.jpg', { type: 'image/jpeg' })] } })

    await waitFor(() => expect(container.querySelector('[role="status"]')?.textContent).toBe(message))
    expect(container.querySelector('.wardrobe-photo-preview')).toBeNull()
  })
})
