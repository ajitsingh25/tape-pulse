try {
  document.documentElement.className = localStorage.getItem('tp-theme') || 'dark'
} catch (e) {
  // storage unavailable: keep the default dark class from index.html
}
