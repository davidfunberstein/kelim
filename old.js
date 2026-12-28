// A phone whose browser part is too old would show an empty screen: say so instead.
setTimeout(function () {
  if (window.started) return;
  document.getElementById('home').textContent = 'האפליקציה לא נפתחה. באנדרואיד מעדכנים בחנות את Android System WebView ואת Chrome, ובאייפון את iOS, ופותחים שוב.';
  document.getElementById('home').style.padding = '60px 24px';
}, 8000);
