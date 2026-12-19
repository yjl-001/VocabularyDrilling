/* global document, window */
// Read before loading the stylesheet so a saved dark theme never flashes light.
const themeKey = 'englishnativer.taskGraph.theme'
const root = document.documentElement
root.dataset.theme = 'light'
try {
  if (window.localStorage.getItem(themeKey) === 'dark') root.dataset.theme = 'dark'
} catch {
  // Local files and private browsing can restrict storage.
}

document.addEventListener('DOMContentLoaded', () => {
  for (const choice of document.querySelectorAll('#theme input')) {
    choice.checked = choice.value === root.dataset.theme
    choice.onchange = () => {
      root.dataset.theme = choice.value
      try {
        window.localStorage.setItem(themeKey, choice.value)
      } catch {
        // The selection still works for this page.
      }
    }
  }
})
