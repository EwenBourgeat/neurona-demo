'use strict';

// Server-backed installations use the same interface without starting a browser worker.
const browserStation = (() => {
  const running = new Map();
  const unsaved = new Map();
  let database;
  let queue = Promise.resolve();
  let activeTasks = 0;

  function openDatabase() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const opening = indexedDB.open('neurona-station', 1);
        opening.onupgradeneeded = () => {
          opening.result.createObjectStore('reports', {keyPath: 'id'});
          opening.result.createObjectStore('exports');
        };
        opening.onsuccess = () => {
          const db = opening.result;
          db.onversionchange = () => { db.close(); database = null; };
          resolve(db);
        };
        opening.onerror = () => reject(opening.error);
      }).catch(error => {
        database = null;
        throw error;
      });
    }
    return database;
  }

  async function read(store, method, ...args) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const request = db.transaction(store).objectStore(store)[method](...args);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function save(report, csv) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(['reports', 'exports'], 'readwrite');
      transaction.objectStore('reports').put(report);
      transaction.objectStore('exports').put(csv, report.id);
      transaction.oncomplete = resolve;
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async function execute(id, files, sensor, example) {
    const job = running.get(id);
    job.state = 'running';
    job.message = 'Chargement du moteur scientifique dans le navigateur…';
    let worker;
    try {
      const result = await new Promise((resolve, reject) => {
        worker = new Worker('/assets/analysis-worker.js');
        worker.onmessage = ({data}) => {
          if (data.type === 'progress') {
            job.message = data.message;
            job.percent = data.percent;
          } else if (data.type === 'result') {
            resolve(data);
          } else if (data.type === 'error') {
            reject(new Error(data.message));
          }
        };
        worker.onerror = event => reject(new Error(event.message || 'Impossible de démarrer le moteur scientifique.'));
        worker.onmessageerror = () => reject(new Error('Le navigateur n’a pas pu lire le résultat.'));
        worker.postMessage({type:'analyze', files, sensor, example});
      });
      const report = {...result.report, id, date:new Date().toISOString(), example};
      const csv = result.csv instanceof Blob ? result.csv : new Blob([result.csv], {type:'text/csv'});
      try {
        await save(report, csv);
      } catch {
        unsaved.set(id, {report, csv});
      }
      running.delete(id);
    } catch (error) {
      Object.assign(job, {state:'error', message:error.message || 'Le calcul a été interrompu.'});
    } finally {
      if (worker) worker.terminate();
      activeTasks--;
    }
  }

  function start(files, sensor, example) {
    if (!window.Worker || !window.WebAssembly) {
      throw new Error('Cet appareil ne prend pas en charge le moteur WebAssembly. Utilisez la version à télécharger.');
    }
    const id = crypto.randomUUID().replaceAll('-', '');
    running.set(id, {state:'queued', percent:0, message:'En attente du moteur d’analyse…'});
    activeTasks++;
    queue = queue.then(() => execute(id, files, sensor, example));
    return {id};
  }

  async function history() {
    const reports = await read('reports', 'getAll').catch(() => []);
    for (const {report} of unsaved.values()) reports.push(report);
    return reports.sort((a, b) => b.date.localeCompare(a.date));
  }

  async function status(id) {
    if (running.has(id)) return running.get(id);
    if (unsaved.has(id)) {
      const {report, csv} = unsaved.get(id);
      return {state:'done', result:report, csv, unsaved:true};
    }
    const report = await read('reports', 'get', id).catch(() => null);
    if (report) {
      return {state:'done', result:report, csv:await read('exports', 'get', id)};
    }
    return {state:'error', message:'Analyse introuvable dans ce navigateur. Une analyse interrompue en fermant ou en rechargeant l’onglet doit être relancée.'};
  }

  window.addEventListener('beforeunload', event => {
    if (activeTasks) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  return {start, history, status};
})();
