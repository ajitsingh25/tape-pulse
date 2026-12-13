try {
  var theme = localStorage.getItem('tp-theme') === 'light' ? 'light' : 'dark'
  document.documentElement.classList.remove('dark', 'light')
  document.documentElement.classList.add(theme)
} catch (e) {
  // storage unavailable: keep the default dark class from index.html
}
