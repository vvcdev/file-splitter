document.addEventListener('DOMContentLoaded', () => {
  // Elements
  const dropZone = document.getElementById('drop-zone');
  const fileInput = document.getElementById('file-input');
  const fileInfo = document.getElementById('file-info');
  const configSection = document.getElementById('config-section');
  const splitCountInput = document.getElementById('split-count');
  const btnMinus = document.getElementById('btn-minus');
  const btnPlus = document.getElementById('btn-plus');
  const processBtn = document.getElementById('process-btn');
  const statusMessage = document.getElementById('status-message');

  let currentFile = null;

  // --- UI Interactivity ---

  // Handle Drag & Drop
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, preventDefaults, false);
  });

  function preventDefaults(e) {
    e.preventDefault();
    e.stopPropagation();
  }

  ['dragenter', 'dragover'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => dropZone.classList.add('dragover'), false);
  });

  ['dragleave', 'drop'].forEach(eventName => {
    dropZone.addEventListener(eventName, () => dropZone.classList.remove('dragover'), false);
  });

  dropZone.addEventListener('drop', handleDrop, false);
  dropZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', handleFileSelect);

  function handleDrop(e) {
    const dt = e.dataTransfer;
    const files = dt.files;
    if (files.length) {
      handleFiles(files[0]);
    }
  }

  function handleFileSelect(e) {
    if (e.target.files.length) {
      handleFiles(e.target.files[0]);
    }
  }

  function handleFiles(file) {
    const validTypes = ['application/pdf', 'text/plain'];
    
    if (!validTypes.includes(file.type)) {
      showStatus('Invalid file type. Please upload a PDF or TXT file.', 'error');
      currentFile = null;
      updateUIState();
      return;
    }

    currentFile = file;
    fileInfo.textContent = `${file.name} (${formatBytes(file.size)})`;
    fileInfo.classList.add('active');
    showStatus('', '');
    updateUIState();
  }

  // Handle Number Input
  btnMinus.addEventListener('click', () => {
    let val = parseInt(splitCountInput.value);
    if (val > parseInt(splitCountInput.min)) {
      splitCountInput.value = val - 1;
    }
  });

  btnPlus.addEventListener('click', () => {
    let val = parseInt(splitCountInput.value);
    if (val < parseInt(splitCountInput.max)) {
      splitCountInput.value = val + 1;
    }
  });

  splitCountInput.addEventListener('input', () => {
    let val = parseInt(splitCountInput.value);
    if (isNaN(val) || val < 2) splitCountInput.value = 2;
    if (val > 100) splitCountInput.value = 100;
  });

  function updateUIState() {
    if (currentFile) {
      configSection.classList.remove('disabled');
    } else {
      configSection.classList.add('disabled');
    }
  }

  function showStatus(msg, type) {
    statusMessage.textContent = msg;
    statusMessage.className = 'status-message';
    if (type) statusMessage.classList.add(type);
  }

  function setLoading(isLoading) {
    if (isLoading) {
      processBtn.classList.add('loading');
      processBtn.disabled = true;
      configSection.classList.add('disabled');
    } else {
      processBtn.classList.remove('loading');
      processBtn.disabled = false;
      configSection.classList.remove('disabled');
    }
  }

  function formatBytes(bytes, decimals = 2) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }


  // --- Processing Logic ---

  processBtn.addEventListener('click', async () => {
    if (!currentFile) return;
    
    const parts = parseInt(splitCountInput.value);
    setLoading(true);
    showStatus('Processing...', '');

    try {
      const zip = new JSZip();
      
      if (currentFile.type === 'application/pdf') {
        await processPDF(currentFile, parts, zip);
      } else if (currentFile.type === 'text/plain') {
        await processTXT(currentFile, parts, zip);
      }

      showStatus('Zipping files...', '');
      const zipContent = await zip.generateAsync({ type: 'blob' });
      
      // Trigger download
      const downloadUrl = URL.createObjectURL(zipContent);
      const a = document.createElement('a');
      a.href = downloadUrl;
      const originalName = currentFile.name.substring(0, currentFile.name.lastIndexOf('.'));
      a.download = `${originalName}_split.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(downloadUrl);

      showStatus('Success! Download started.', 'success');
    } catch (error) {
      console.error(error);
      showStatus('An error occurred during splitting.', 'error');
    } finally {
      setLoading(false);
    }
  });


  async function processTXT(file, parts, zip) {
    const text = await file.text();
    // Try splitting by lines first to keep logical flow
    let lines = text.split('\n');
    let useLines = lines.length >= parts;

    const baseName = file.name.substring(0, file.name.lastIndexOf('.'));

    if (useLines) {
      const linesPerPart = Math.ceil(lines.length / parts);
      for (let i = 0; i < parts; i++) {
        const chunkLines = lines.slice(i * linesPerPart, (i + 1) * linesPerPart);
        if (chunkLines.length === 0) continue; // In case parts > lines length
        
        const content = chunkLines.join('\n');
        zip.file(`${baseName}_part_${i + 1}.txt`, content);
      }
    } else {
      // Fallback: split by characters
      const charsPerPart = Math.ceil(text.length / parts);
      for (let i = 0; i < parts; i++) {
        const content = text.substring(i * charsPerPart, (i + 1) * charsPerPart);
        if (content.length === 0) continue;
        zip.file(`${baseName}_part_${i + 1}.txt`, content);
      }
    }
  }


  async function processPDF(file, parts, zip) {
    const arrayBuffer = await file.arrayBuffer();
    const { PDFDocument } = PDFLib;
    
    const srcDoc = await PDFDocument.load(arrayBuffer);
    const totalPages = srcDoc.getPageCount();

    if (parts > totalPages) {
      throw new Error(`Cannot split into ${parts} parts. Document only has ${totalPages} pages.`);
    }

    const pagesPerPart = Math.ceil(totalPages / parts);
    const baseName = file.name.substring(0, file.name.lastIndexOf('.'));

    for (let i = 0; i < parts; i++) {
      const newDoc = await PDFDocument.create();
      
      const startPage = i * pagesPerPart;
      const endPage = Math.min((i + 1) * pagesPerPart, totalPages);
      
      if (startPage >= totalPages) break; // Finished

      // Copy pages from srcDoc to newDoc
      const pageIndices = [];
      for (let j = startPage; j < endPage; j++) {
        pageIndices.push(j);
      }

      const copiedPages = await newDoc.copyPages(srcDoc, pageIndices);
      copiedPages.forEach(page => newDoc.addPage(page));

      const pdfBytes = await newDoc.save();
      zip.file(`${baseName}_part_${i + 1}.pdf`, pdfBytes);
    }
  }

});
