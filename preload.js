'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const allowedCommands = new Set([
  'auth.state', 'auth.create', 'auth.login', 'auth.logout', 'dashboard',
  'accounts.list', 'accounts.save',
  'clinic.get', 'clinic.save', 'practitioners.list', 'practitioners.add',
  'patients.list', 'patients.search', 'patients.get', 'patients.save', 'records.save', 'courses.save',
  'appointments.list', 'appointments.save',
  'sessions.list', 'sessions.save', 'invoices.list', 'invoices.save', 'payments.add',
  'invoices.cancel', 'invoices.get', 'reports', 'backup.export', 'backup.choose', 'backup.restore', 'license.status', 'license.import'
]);

contextBridge.exposeInMainWorld('kineClinic', {
  invoke(command, payload) {
    if (typeof command !== 'string' || !allowedCommands.has(command)) {
      return Promise.resolve({ ok: false, message: 'Commande non autorisée.' });
    }
    return ipcRenderer.invoke('api', command, payload);
  },
  onSessionExpired(callback) {
    if (typeof callback !== 'function') return () => {};
    const listener = () => callback();
    ipcRenderer.on('session-expired', listener);
    return () => ipcRenderer.removeListener('session-expired', listener);
  }
});
