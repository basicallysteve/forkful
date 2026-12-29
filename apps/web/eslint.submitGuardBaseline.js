// Files with a form that do not yet use useSubmitGuard (#887). Migrate them in small batches
// (auth screens first) and delete each entry as you go: a listed file that uses the hook fails lint.
// Never add a file here; new forms must use the hook.
export default [
  'src/components/BarcodeScanner/BarcodeScanner.tsx',
  'src/components/QuickAddFoodModal/QuickAddFoodModal.tsx',
  'src/views/Admin/AdminRequirePasswordReset.tsx',
  'src/views/Admin/AdminWaitlist.tsx',
  'src/views/CreateAccount/CreateAccount.tsx',
  'src/views/ForgotPassword/ForgotPassword.tsx',
  'src/views/Login/Login.tsx',
  'src/views/Profile/Profile.tsx',
  'src/views/Recipe/ReviewsTab.tsx',
  'src/views/ResetPassword/ResetPassword.tsx',
  'src/views/Waitlist/WaitlistForm.tsx',
]
