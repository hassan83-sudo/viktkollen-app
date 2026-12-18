import { requestOpenHelpSection } from '../../features/aiHelp/aiHelpTools.js'

// #236: the one shared button in locked features. It opens Inställningar ›
// Abonnemang through the app's existing section navigation.
export default function SubscriptionPageButton() {
  return (
    <button type="button" className="subscription-page-button" onClick={() => requestOpenHelpSection('abonnemang')}>
      Abonnemang från 12 kr/mån
    </button>
  )
}
