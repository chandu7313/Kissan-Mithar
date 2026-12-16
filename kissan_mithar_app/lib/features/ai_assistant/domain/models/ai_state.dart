enum AIAssistantState {
  idle,
  aiSpeaking,

  /// The farmer stopped KM 360 while it was speaking.
  interrupted,
  readyToListen,
  listening,
  recording,
  processing,
  understanding,
  askingFollowup,
  confirming,
  executingAction,
  success,
  retry,
  expertEscalation,
  error,
}
