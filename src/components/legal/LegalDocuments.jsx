// Purchase terms and privacy policy, shared by Settings and the sign-up form,
// so the texts a new customer can open before registering are the same ones.
export function PurchaseTermsText({ t }) {
  return (
    <div>
      <h4>{t('legal.subscription')}</h4>
      <p>{t('legal.paymentText')}</p>
      <h4>{t('legal.usage')}</h4>
      <p>{t('legal.usageText')}</p>
      <h4>{t('legal.consumerRights')}</h4>
      <p>{t('legal.consumerRightsText')}</p>
      <h4>{t('legal.contact')}</h4>
      <p>AppsOnTheGo · {t('legal.emailLabel')}: <a href="mailto:support@appsonthego.se">support@appsonthego.se</a></p>
    </div>
  )
}

export function PrivacyPolicyText({ t }) {
  return (
    <div>
      <h4>{t('legal.data')}</h4>
      <p>{t('legal.dataText')}</p>
      <h4>{t('legal.support')}</h4>
      <p>{t('legal.supportText')}</p>
      <h4>{t('legal.ai')}</h4>
      <p>{t('legal.aiText')}</p>
      <h4>{t('legal.choices')}</h4>
      <p>{t('legal.choicesText')}</p>
      <h4>{t('legal.contact')}</h4>
      <p>AppsOnTheGo · {t('legal.emailLabel')}: <a href="mailto:support@appsonthego.se">support@appsonthego.se</a></p>

    </div>
  )
}
