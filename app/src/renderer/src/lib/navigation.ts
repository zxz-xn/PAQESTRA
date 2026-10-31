/** Lets non-React code (stores, event bridge) drive the router. */

type NavigateFn = (path: string) => void;

let navigateFn: NavigateFn | null = null;

export function bindNavigate(fn: NavigateFn | null): void {
  navigateFn = fn;
}

export function navigateTo(path: string): void {
  if (navigateFn) {
    navigateFn(path);
    return;
  }
  if (typeof window !== 'undefined') {
    window.location.hash = `#${path}`;
  }
}
