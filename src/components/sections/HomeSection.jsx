import { useEffect } from 'react'
import StartupScreen from '../app/StartupScreen.jsx'
import { useTranslation } from 'react-i18next'
import { isArgentinaVisitor } from '../AuthPanel.jsx'
import AppErrorBoundary from '../AppErrorBoundary.jsx'
import AppSection from '../app/AppSection.jsx'
import OverviewDashboard from '../app/OverviewDashboard.jsx'
import HomeNoticeShortcuts from '../app/HomeNoticeShortcuts.jsx'
import StartPlanGate from '../billing/StartPlanGate.jsx'
import { useHomeImagesReady } from '../../services/homeImageWarmup.js'
import { noteHomeStartPart } from '../../services/startTiming.js'

function HomeSection({
  activeSection,
  adaptiveCoachFeedback,
  calorieGoal,
  caloriesToday,
  chatInput,
  checkIn,
  currentWeight,
  dashboardData,
  email,
  foods,
  goalsHabits,
  healthSnapshot,
  isAdmin = false,
  initialTrial,
  isAiSpeaking,
  isAuthenticated,
  isListening,
  isVoiceConversationActive,
  isVoiceMuted,
  meals,
  navigationIntent,
  nutritionGoals,
  onAddMeal,
  onAvatarLiveContextChange,
  onAvatarSurfaceChange,
  onChatInputChange,
  onEditProfile,
  onLogWeight,
  onNavigateSection,
  onSearchNavigate,
  onNavigationIntentConsumed,
  onOpenAiCoach,
  onOpenWellbeing,
  onPurchaseConfirmationDone,
  onScanFood,
  onSendChatMessage,
  onStartVoiceInput,
  onStopAiVoiceResponse,
  onToggleVoiceMute,
  onVoiceCleanup,
  profile,
  progressInsights,
  proteinGoal,
  proteinToday,
  purchaseConfirmation = null,
  reminderState,
  selectedMealDate,
  syncStatus,
  userId,
  voiceStatus,
  weights,
}) {
  const { t } = useTranslation('home')
  const homeImagesReady = useHomeImagesReady()
  useEffect(() => {
    if (homeImagesReady) noteHomeStartPart('images')
  }, [homeImagesReady])
  const openNotices = (target) => {
    onNavigateSection?.('notices')

    if (!target) return

    const roomByTarget = {
      alarm: 'bedroom',
      bathroom: 'bathroom',
      timer: 'kitchen',
    }

    const openTarget = () => {
      if (target === 'reminder') {
        const heading = document.getElementById('quick-reminders-heading')
        heading?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
        heading?.focus?.({ preventScroll: true })
        return Boolean(heading)
      }

      const roomId = roomByTarget[target]
      const button = roomId ? document.querySelector(`[data-notice-room="${roomId}"]`) : null
      if (!button) return false
      if (button.getAttribute('aria-expanded') !== 'true') button.click()
      button.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
      button.focus?.({ preventScroll: true })
      return true
    }

    window.requestAnimationFrame(() => {
      if (openTarget()) return
      window.setTimeout(openTarget, 120)
    })
  }

  return (
    <AppSection
      activeSection={activeSection}
      id="home"
      label={t('sectionLabel')}
    >
      {/* Holds the start view until the background and scan-card picture
          can appear with the Scan button and the navigation menu. */}
      {homeImagesReady ? null : <><span className="home-start-pending" hidden /><StartupScreen announce={false} /></>}
      {isArgentinaVisitor() ? (
        <a href="#contract-withdrawal" onClick={(event) => {
          event.preventDefault()
          onNavigateSection?.('abonnemang')
        }}>
          Botón de Arrepentimiento
        </a>
      ) : null}
      <AppErrorBoundary
        area="dashboard"
        resetKey={healthSnapshot.date}
        title={t('overviewError')}
      >
        <StartPlanGate initialTrial={initialTrial} isAdmin={isAdmin} userId={userId === 'local-user' ? '' : userId} onChoosePlan={() => onNavigateSection?.('abonnemang', 'choose-plan')}>
        <OverviewDashboard
          adaptiveCoachFeedback={adaptiveCoachFeedback}
          calorieGoal={calorieGoal}
          caloriesToday={caloriesToday}
          chatInput={chatInput}
          checkIn={checkIn}
          currentWeight={currentWeight}
          email={email}
          foods={foods}
          goalsHabits={goalsHabits}
          healthScore={dashboardData?.healthScore?.score}
          healthSnapshot={healthSnapshot}
          isAdmin={isAdmin}
          isAiSpeaking={isAiSpeaking}
          isAuthenticated={isAuthenticated}
          isListening={isListening}
          isVoiceConversationActive={isVoiceConversationActive}
          isVoiceMuted={isVoiceMuted}
          meals={meals}
          navigationIntent={navigationIntent}
          nutritionGoals={nutritionGoals}
          onAddMeal={onAddMeal}
          onAvatarLiveContextChange={onAvatarLiveContextChange}
          onAvatarSurfaceChange={onAvatarSurfaceChange}
          onChatInputChange={onChatInputChange}
          onEditProfile={onEditProfile}
          onLogWeight={onLogWeight}
          onNavigateSection={onNavigateSection}
          onSearchNavigate={onSearchNavigate}
          onNavigationIntentConsumed={onNavigationIntentConsumed}
          onOpenAiCoach={onOpenAiCoach}
          onOpenWellbeing={onOpenWellbeing}
          onPurchaseConfirmationDone={onPurchaseConfirmationDone}
          onScanFood={onScanFood}
          onSendChatMessage={onSendChatMessage}
          onViewSubscription={() => onNavigateSection?.('abonnemang')}
          purchaseConfirmation={isAdmin ? null : purchaseConfirmation}
          onStartVoiceInput={onStartVoiceInput}
          onStopAiVoiceResponse={onStopAiVoiceResponse}
          onToggleVoiceMute={onToggleVoiceMute}
          onVoiceCleanup={onVoiceCleanup}
          profile={profile}
          progressInsights={progressInsights}
          proteinGoal={proteinGoal}
          proteinToday={proteinToday}
          reminderState={reminderState}
          selectedDate={selectedMealDate}
          syncStatus={syncStatus}
          userId={userId}
          voiceStatus={voiceStatus}
          weeklyWeightChange={dashboardData?.weeklyWeightChange}
          weights={weights}
        />
        </StartPlanGate>
        {isAdmin ? (
          <HomeNoticeShortcuts onOpenNotices={openNotices} onOpenPlace={() => onNavigateSection?.('place')} onSearchNavigate={onSearchNavigate} />
        ) : null}
      </AppErrorBoundary>
    </AppSection>
  )
}

export default HomeSection
