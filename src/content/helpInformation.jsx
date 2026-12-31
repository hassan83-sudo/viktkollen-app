// Help & Information in Settings. These texts were moved unchanged from Tips & Updates
// (Updated app icon, computer use, photo upload, Display & Layout, Share) and, for
// Technology & AI, from the provider note that was in Tips & Updates until 24 Dec 2026.
// "Follow us" is not listed: no official social media links exist yet.

export const SHARE_URL = 'https://infoonthego.vercel.app/'

// The service providers, each with its official logo (public/brand-logos), opening in a new tab.
const providerLink = (href, logo, name) => (
  <a className="help-provider-link" href={href} rel="noopener noreferrer" target="_blank">
    <span className="help-provider-logo"><img alt="" decoding="async" height="16" src={`/brand-logos/${logo}.svg`} width="16" /></span>
    {name}
  </a>
)

export const HELP_INFORMATION_ITEMS = [
  {
    id: 'updated-app-icon',
    title: 'Updated app icon',
    body: (
      <>
        <p>If your iPhone still displays the old app icon, remove the old Home Screen shortcut. Then open InfoOnTheGo in Safari and add it to your Home Screen again with Open as Web App turned off.</p>
        <p>You do not need to create a new account. Your subscription and account details will remain unchanged.</p>
      </>
    ),
  },
  {
    id: 'computer',
    title: 'Use InfoOnTheGo on your computer',
    body: (
      <>
        <p>Use InfoOnTheGo directly in your web browser. Installed web app mode is temporarily unavailable.</p>
        <p>Simply sign in with your existing account.</p>
      </>
    ),
  },
  {
    id: 'upload-photos',
    title: 'Upload photos from your computer',
    body: (
      <>
        <p>You can upload photos of plants, animals, insects and other supported subjects directly from your computer to identify them and get more information.</p>
        <p>Please upload your own photos or images that you have permission to upload and use for analysis. If you are unsure about image usage rights, use your own photos.</p>
      </>
    ),
  },
  {
    id: 'display-layout',
    title: 'Display & Layout',
    body: (
      <>
        <p>On some devices, content may appear too large or slightly misaligned. If this happens, you can adjust the view by pinching or spreading two fingers on the screen to zoom in or out.</p>
        <p>You can use two fingers to zoom in or out, where supported by your browser.</p>
        <p>We are continuously working to improve the layout across different devices and screen sizes.</p>
      </>
    ),
  },
  {
    id: 'share',
    title: 'Share InfoOnTheGo',
    body: (
      <>
        <p>Feel free to share InfoOnTheGo.</p>
        <p><a className="help-link" href={SHARE_URL} rel="noopener noreferrer" target="_blank">{SHARE_URL}</a></p>
      </>
    ),
  },
  {
    // Hidden for now (26 Dec 2026). Kept so it can be shown again by removing `hidden`.
    id: 'technology-ai',
    hidden: true,
    title: 'Technology & AI',
    body: (
      <p>
        InfoOnTheGo uses {providerLink('https://supabase.com/', 'supabase', 'Supabase')},{' '}
        {providerLink('https://vercel.com/', 'vercel', 'Vercel')} and{' '}
        {providerLink('https://ai.google/', 'google', 'Google AI')} to provide its services. AI-generated results may contain errors.
      </p>
    ),
  },
]
