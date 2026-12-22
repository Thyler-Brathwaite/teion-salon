// Moving focus to the page title helps keyboard and screen-reader users, but only after a navigation:
// on the first load the browser starts at the top of the page by itself.
let navigated = false

export function markNavigated() {
  navigated = true
}

export function hasNavigated() {
  return navigated
}
