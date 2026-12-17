import '../../../l10n/app_localizations.dart';
import '../providers/auth_provider.dart';

/// The message shown to the farmer when sending or checking a login code did not work.
String loginProblemMessage(AppLocalizations l10n, LoginOutcome outcome, {required bool sendingCode}) {
  switch (outcome.problem) {
    case LoginProblem.offline:
      return '${l10n.offlineTitle}. ${l10n.offlineHint}';
    case LoginProblem.phoneInvalid:
      return l10n.enterValidMobile;
    case LoginProblem.smsFailed:
      return l10n.smsNotSent;
    case LoginProblem.waitBeforeResend:
      return l10n.otpWaitSeconds(outcome.waitSeconds ?? 30);
    case LoginProblem.codeWrong:
      final left = outcome.attemptsLeft;
      return left == null ? l10n.invalidOtpTryAgain : l10n.otpWrongTriesLeft(left);
    case LoginProblem.codeExpired:
      return l10n.otpExpired;
    case LoginProblem.codeLocked:
      return l10n.otpLocked;
    case LoginProblem.tooManyTries:
      return l10n.tooManyTriesWait;
    case LoginProblem.unknown:
    case null:
      return sendingCode ? l10n.failedToSendOtp : l10n.invalidOtpTryAgain;
  }
}

/// Indian mobile numbers: 10 digits starting with 6, 7, 8 or 9.
bool isValidIndianMobile(String digits) => RegExp(r'^[6-9]\d{9}$').hasMatch(digits);

/// The voice guide's clip for a login problem (null when the words on screen are enough).
String? loginProblemPrompt(LoginProblem? problem) {
  switch (problem) {
    case LoginProblem.offline:
      return 'network.offline';
    case LoginProblem.phoneInvalid:
      return 'phone.invalid';
    case LoginProblem.smsFailed:
      return 'otp.sms_failed';
    case LoginProblem.codeWrong:
      return 'otp.wrong';
    case LoginProblem.codeExpired:
      return 'otp.expired';
    case LoginProblem.codeLocked:
      return 'otp.locked';
    case LoginProblem.waitBeforeResend:
    case LoginProblem.tooManyTries:
    case LoginProblem.unknown:
    case null:
      return null;
  }
}
