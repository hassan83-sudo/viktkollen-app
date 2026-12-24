// Only detect identifiable mobile in-app browsers, not ordinary social referrals.
export function getSocialInstallPlatform(userAgent = '', maxTouchPoints = 0) {
  const agent = String(userAgent)
  if (!/FBAN|FBAV|FB_IAB|FB4A|FB_IOS|FBIOS|Instagram|TikTok|musical_ly|BytedanceWebview|Aweme/i.test(agent)) return null
  if (/iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(agent)) return 'android'
  return null
}
