const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('wv', {
  detectBrowsers: () => ipcRenderer.invoke('wv:detect-browsers'),
  envStatus: () => ipcRenderer.invoke('wv:env-status'),
  start: (cfg) => ipcRenderer.invoke('wv:start', cfg),
  stop: () => ipcRenderer.invoke('wv:stop'),
  confirm: (id, decision) => ipcRenderer.invoke('wv:confirm', { id, decision }),
  onEvent: (cb) => {
    const h = (_e, ev) => cb(ev)
    ipcRenderer.on('wv:event', h)
    return () => ipcRenderer.removeListener('wv:event', h)
  },
})
