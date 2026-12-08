export interface OnboardingAutoLaunchInput { newProject: boolean; completed: boolean; }
export function shouldAutoLaunchTour({ newProject, completed }: OnboardingAutoLaunchInput): boolean {
  if (completed) return false;
  if (newProject) return false;
  return true;
}
