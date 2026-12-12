/** @vitest-environment jsdom */
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../i18n/index.js'
import { helpCenterEn, helpCenterSv } from '../../i18n/helpCenterResources.js'
import { HelpCenter, HelpCenterEntry } from './HelpCenter.jsx'
import {
  helpGuides,
  helpImageLanguage,
  helpStepImage,
  troubleshootingSteps,
} from './helpCenterGuides.js'

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '../../../public')

afterEach(async () => {
  cleanup()
  await act(async () => { await i18n.changeLanguage('sv') })
})

describe('Help Center content', () => {
  it('covers every guide the sprint asks for', () => {
    expect(helpGuides.map((guide) => guide.id)).toEqual([
      'scanDiscover', 'foodScan', 'wardrobe', 'mealCalendar', 'checklist',
      'packing', 'subscription', 'support', 'install', 'account',
    ])
  })

  it('has the food scan steps in the required order', () => {
    const foodScan = helpGuides.find((guide) => guide.id === 'foodScan')
    expect(foodScan.steps).toEqual(['choose', 'photo', 'approve', 'wait', 'check', 'nutrition', 'save'])
  })

  it('keeps reinstalling as the last technical step before contacting support', () => {
    expect(troubleshootingSteps).toEqual([
      'closeCamera', 'restartApp', 'internet', 'permission', 'otherApps',
      'restartPhone', 'update', 'reinstall', 'contact',
    ])
  })

  it.each([['sv', helpCenterSv], ['en', helpCenterEn]])('has a title, text and picture for every step in %s', (language, bundle) => {
    for (const guide of helpGuides) {
      expect(bundle.guides[guide.id].title, guide.id).toBeTruthy()
      expect(bundle.guides[guide.id].summary, guide.id).toBeTruthy()
      for (const stepId of guide.steps) {
        const step = bundle.guides[guide.id].steps[stepId]
        expect(step?.title, `${guide.id}.${stepId}`).toBeTruthy()
        expect(step?.text, `${guide.id}.${stepId}`).toBeTruthy()
        expect(existsSync(join(publicDir, helpStepImage(guide.id, stepId, language))), `${language} ${guide.id}-${stepId}`).toBe(true)
      }
    }
    for (const stepId of troubleshootingSteps) {
      expect(bundle.troubleshooting.steps[stepId].title).toBeTruthy()
      expect(bundle.troubleshooting.steps[stepId].text).toBeTruthy()
    }
  })

  it('has the same keys in Swedish and English', () => {
    const keys = (value, prefix = '') => Object.entries(value).flatMap(([key, child]) => (
      child && typeof child === 'object' ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`]
    )).sort()
    expect(keys(helpCenterEn)).toEqual(keys(helpCenterSv))
  })

  it('uses Swedish pictures for Swedish and English pictures for every other language', () => {
    expect(helpImageLanguage('sv')).toBe('sv')
    expect(helpImageLanguage('sv-SE')).toBe('sv')
    expect(helpImageLanguage('en')).toBe('en')
    expect(helpImageLanguage('de')).toBe('en')
    expect(helpImageLanguage(undefined)).toBe('en')
  })
})

describe('HelpCenter', () => {
  it('opens a guide and walks through it one step at a time', () => {
    render(<HelpCenter />)

    fireEvent.click(screen.getByRole('button', { name: /Matskanning/ }))
    expect(screen.getByText('Steg 1 av 7')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '1. Välj Mat och måltider' })).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('src')).toBe('/help/sv/foodScan-choose.webp')
    expect(screen.queryByRole('button', { name: 'Tillbaka' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Nästa' }))
    expect(screen.getByText('Steg 2 av 7')).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('src')).toBe('/help/sv/foodScan-photo.webp')
    expect(screen.getByText(helpCenterSv.illustrationNote)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Tillbaka' }))
    expect(screen.getByText('Steg 1 av 7')).toBeTruthy()
  })

  it('shows the estimate warning in the food scan guide', () => {
    render(<HelpCenter initialGuideId="foodScan" />)

    const warning = screen.getByRole('note')
    expect(within(warning).getByText('Analysresultatet är en uppskattning')).toBeTruthy()
    expect(warning.textContent).toContain('kan innehålla fel')
  })

  it('lists the troubleshooting steps in order and can contact support', () => {
    const onContactSupport = vi.fn()
    render(<HelpCenter onContactSupport={onContactSupport} />)

    fireEvent.click(screen.getByRole('button', { name: /Felsökning/ }))
    const steps = screen.getAllByRole('listitem').filter((item) => item.querySelector('strong'))
    expect(steps.map((item) => item.querySelector('strong').textContent)).toEqual(
      troubleshootingSteps.map((stepId) => helpCenterSv.troubleshooting.steps[stepId].title),
    )
    expect(screen.getByText('Svart kamerabild')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Kontakta Kundtjänst' }))
    expect(onContactSupport).toHaveBeenCalledTimes(1)
  })

  it('shows English texts and pictures in English', async () => {
    await act(async () => { await i18n.changeLanguage('en') })
    render(<HelpCenter initialGuideId="foodScan" />)

    expect(screen.getByText('Step 1 of 7')).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('src')).toBe('/help/en/foodScan-choose.webp')
    expect(screen.getByText('The analysis is an estimate')).toBeTruthy()
  })
})

describe('HelpCenterEntry', () => {
  it('opens and closes the Help Center in place', () => {
    render(<HelpCenterEntry context="support" />)

    expect(screen.getByText(helpCenterSv.openFromSupport)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Öppna Hjälpcenter' }))
    expect(screen.getByRole('button', { name: /Digital garderob/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Stäng Hjälpcenter' }))
    expect(screen.getByRole('button', { name: 'Öppna Hjälpcenter' })).toBeTruthy()
  })
})
