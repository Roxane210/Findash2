try {
  var cs = localStorage.getItem('color-scheme');
  if (cs === 'light' || cs === 'dark') {
    var m = document.querySelector('meta[name="color-scheme"]');
    if (m) m.setAttribute('content', cs);
  }
  var dn = localStorage.getItem('findash_ui_density');
  if (dn === 'compact' || dn === 'comfort') {
    document.documentElement.dataset.density = dn;
  }
} catch (e) {}
