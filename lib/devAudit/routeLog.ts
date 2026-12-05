/** Écrans visités (audit de développement) : pour situer une erreur dans un parcours. */
const routes: string[] = [];
export const routeLog = (): string[] => routes.slice();
export function noteRoute(path: string): void {
  if (routes[routes.length - 1] === path) return;
  routes.push(path);
  if (routes.length > 60) routes.splice(0, routes.length - 60);
}
