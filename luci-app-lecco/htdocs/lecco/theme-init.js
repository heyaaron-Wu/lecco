try{const p=JSON.parse(localStorage.getItem('lecco.console.preferences')||'{}');document.documentElement.dataset.theme=['dark','light'].includes(p.theme)?p.theme:'system';}catch{}
