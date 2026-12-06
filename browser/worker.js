/* Each dedicated worker owns one analysis and its Python/WASM memory. */
const runtime = 'https://cdn.jsdelivr.net/pyodide/v0.28.3/full/';
const progress = (message, percent) => postMessage({type:'progress', message, percent});

async function zipFiles(py, file) {
  const zipPath = '/archive/' + file.name;
  py.FS.mkdir('/archive');
  py.FS.mount(py.FS.filesystems.WORKERFS, {files:[file]}, '/archive');
  const listEntries = py.globals.get('archive_entries');
  const readMember = py.globals.get('read_member');
  try {
    const entries = JSON.parse(listEntries(zipPath));
    const files = [];
    for (const entry of entries) {
      progress('Décompression de ' + entry.name, 6);
      if (entry.size > 200 * 1024 * 1024 && !navigator.storage?.getDirectory)
        throw new Error('Pour ce ZIP volumineux, décompressez ses CSV puis déposez-les ensemble.');
      const chunks = [];
      let storage, disk, access;
      const tempName = 'neurona-' + crypto.randomUUID();
      try {
        if (entry.size > 32 * 1024 * 1024 && navigator.storage?.getDirectory) {
          storage = await navigator.storage.getDirectory();
          disk = await storage.getFileHandle(tempName, {create:true});
          access = await disk.createSyncAccessHandle();
        }
        let offset = 0;
        readMember(zipPath, entry.entry, data => {
          const buffer = data.getBuffer('u8');
          try {
            if (access) {
              const length = access.write(buffer.data, {at:offset});
              if (length !== buffer.data.byteLength) throw new Error('Espace disque insuffisant.');
              offset += length;
            } else {
              chunks.push(new Blob([buffer.data]));
            }
          } finally {
            buffer.release();
          }
        });
        if (access) {
          access.close();
          access = null;
          const extracted = await disk.getFile();
          files.push(new File([extracted], entry.name));
          // Retain the origin-private file while WORKERFS reads its Blob.
          temporaryFiles.push([storage,tempName]);
          storage = null;
        } else {
          files.push(new File(chunks, entry.name));
        }
      } finally {
        if (access) access.close();
        if (storage) await storage.removeEntry(tempName).catch(()=>{});
      }
    }
    return files;
  } finally {
    listEntries.destroy();
    readMember.destroy();
    py.FS.unmount('/archive');
  }
}

const temporaryFiles = [];
let busy = false;
self.onmessage = async ({data}) => {
  if (data.type !== 'analyze' || busy) return;
  busy = true;
  try {
    let files = Array.from(data.files || []);
    if (!data.example && (!files.length || files.length > 5))
      throw new Error('Déposez un ZIP ou 1 à 5 fichiers CSV.');
    if (files.some(f=>!(f instanceof File) || /[/\\]/.test(f.name)) ||
        new Set(files.map(f=>f.name)).size !== files.length)
      throw new Error('Le nom de chaque fichier doit être distinct.');
    if (files.reduce((bytes,f)=>bytes+f.size,0)>10*1024**3)
      throw new Error('La limite d’un import est de 10 Gio.');
    progress('Chargement du moteur scientifique dans le navigateur', 1);
    importScripts(runtime + 'pyodide.js');
    const py = await loadPyodide({indexURL:runtime});
    progress('Chargement des bibliothèques de calcul', 2);
    const [response] = await Promise.all([
      fetch(new URL('science.zip',self.location.href)),
      py.loadPackage(['scikit-learn','pandas'])
    ]);
    if (!response.ok) throw new Error('Le jeu de référence est indisponible.');
    py.unpackArchive(new Uint8Array(await response.arrayBuffer()), 'zip', {extractDir:'/neurona'});
    progress('Initialisation des modèles de référence M1 et DM2', 4);
    py.runPython("import sys; sys.path.insert(0,'/neurona'); from execution import analyze, archive_entries, read_member");
    if (files.length === 1 && /\.zip$/i.test(files[0].name)) files = await zipFiles(py,files[0]);
    if (files.some(f=>!f.name.toLowerCase().endsWith('.csv')))
      throw new Error('Déposez des CSV ou une seule archive ZIP.');
    py.FS.mkdir('/campagne');
    if (files.length) py.FS.mount(py.FS.filesystems.WORKERFS, {files}, '/campagne');
    const analyze = py.globals.get('analyze');
    const report = JSON.parse(analyze(JSON.stringify(files.map(f=>f.name)), data.sensor || '', Boolean(data.example), progress));
    analyze.destroy();
    const csv = new Blob([py.FS.readFile('/tmp/predictions.csv')],{type:'text/csv;charset=utf-8'});
    for (const [storage,name] of temporaryFiles.splice(0)) await storage.removeEntry(name);
    postMessage({type:'result',report,csv});
  } catch (error) {
    for (const [storage,name] of temporaryFiles.splice(0)) await storage.removeEntry(name).catch(()=>{});
    console.error(error);
    const detail = (error.message || String(error)).trim().split('\n').at(-1).replace(/^(ValueError|KeyError|BadZipFile): /,'');
    postMessage({type:'error', message:detail || 'Le moteur de calcul est indisponible.'});
  }
};
