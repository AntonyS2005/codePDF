// Configurar PDF.js
pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// Variables globales
let filesArray = [];
let currentFileIndex = -1;
let currentFilePages = [];
let sortableInstance = null;
let finalPagesArray = []; // Array para el orden final de páginas
let finalPagesSortable = null;
let showFinalOrder = false;

// Elementos del DOM
const pdfFilesInput = document.getElementById('pdfFiles');
const dropZone = document.getElementById('dropZone');
const filesSection = document.getElementById('filesSection');
const filesList = document.getElementById('filesList');
const outputSection = document.getElementById('outputSection');
const outputFilename = document.getElementById('outputFilename');
const combineBtn = document.getElementById('combineBtn');
const statusArea = document.getElementById('statusArea');
const pageModal = document.getElementById('pageModal');
const modalTitle = document.getElementById('modalTitle');
const pagesGrid = document.getElementById('pagesGrid');

// Elementos para modal de carga
const loadingModal = document.getElementById('loadingModal');
const loadingFileName = document.getElementById('loadingFileName');
const loadingProgress = document.getElementById('loadingProgress');
const progressFill = document.getElementById('progressFill');
const progressText = document.getElementById('progressText');
const loadingStatus = document.getElementById('loadingStatus');
const cancelProcessing = document.getElementById('cancelProcessing');
const continueBackground = document.getElementById('continueBackground');

// Elementos para vista previa grande
const largePreviewModal = document.getElementById('largePreviewModal');
const largePreviewTitle = document.getElementById('largePreviewTitle');
const largePreviewImage = document.getElementById('largePreviewImage');
const largePreviewContainer = document.getElementById('largePreviewContainer');
const zoomLevel = document.getElementById('zoomLevel');

// Variables para zoom
let currentZoom = 1;
let currentPreviewFileIndex = -1;
let currentPreviewPageNumber = -1;

// Variables para control de procesamiento
let isProcessingCancelled = false;
let isProcessingInBackground = false;
let processingTimeout = null;

// Elementos adicionales que crearemos dinámicamente
let finalOrderSection = null;
let finalPagesList = null;

// Event Listeners
pdfFilesInput.addEventListener('change', handleFileSelect);
dropZone.addEventListener('click', () => pdfFilesInput.click());
combineBtn.addEventListener('click', combinePDFs);
cancelProcessing.addEventListener('click', cancelFileProcessing);
continueBackground.addEventListener('click', continueInBackground);

// Drag and Drop
dropZone.addEventListener('dragover', handleDragOver);
dropZone.addEventListener('dragleave', handleDragLeave);
dropZone.addEventListener('drop', handleDrop);

// Funciones principales
function handleFileSelect(event) {
  const files = Array.from(event.target.files);
  addFiles(files);
}

function handleDragOver(event) {
  event.preventDefault();
  dropZone.classList.add('dragover');
}

function handleDragLeave(event) {
  event.preventDefault();
  dropZone.classList.remove('dragover');
}

function handleDrop(event) {
  event.preventDefault();
  dropZone.classList.remove('dragover');
  
  const files = Array.from(event.dataTransfer.files).filter(file => 
    file.type === 'application/pdf'
  );
  
  if (files.length === 0) {
    showStatus('Por favor, arrastra solo archivos PDF.', 'error');
    return;
  }
  
  addFiles(files);
}

async function addFiles(files) {
  if (files.length === 0) return;
  
  // Reset variables de control
  isProcessingCancelled = false;
  isProcessingInBackground = false;
  
  // Mostrar modal de carga
  showLoadingModal();
  
  // Mostrar botón de continuar en segundo plano después de 3 segundos
  processingTimeout = setTimeout(() => {
    if (!isProcessingCancelled && !isProcessingInBackground) {
      continueBackground.style.display = 'inline-flex';
    }
  }, 3000);
  
  let successCount = 0;
  let errorCount = 0;
  
  for (let i = 0; i < files.length; i++) {
    // Verificar si se canceló el procesamiento
    if (isProcessingCancelled) {
      break;
    }
    
    const file = files[i];
    
    try {
      // Verificar si el archivo ya está en la lista
      const existingFile = filesArray.find(f => 
        f.file.name === file.name && 
        f.file.size === file.size && 
        f.file.lastModified === file.lastModified
      );
      
      if (existingFile) {
        console.log(`Archivo ${file.name} ya está en la lista, omitiendo...`);
        continue;
      }
      
      // Actualizar modal de carga
      updateLoadingProgress(file.name, i, files.length, 'Leyendo archivo PDF...');
      
      const fileInfo = await getFileInfo(file);
      
      // Verificar nuevamente si se canceló durante el procesamiento
      if (isProcessingCancelled) {
        break;
      }
      
      updateLoadingProgress(file.name, i, files.length, 'Generando vistas previas...');
      
      filesArray.push({
        file: file,
        info: fileInfo,
        selectedPages: fileInfo.pages.map(p => p.pageNumber)
      });
      
      successCount++;
      
      // Actualizar progreso
      updateLoadingProgress(file.name, i + 1, files.length, 'Completado');
      
      // Si está en segundo plano, actualizar la UI
      if (isProcessingInBackground) {
        renderFilesList();
        updateSections();
      }
      
    } catch (error) {
      if (isProcessingCancelled) break;
      
      errorCount++;
      console.error('Error procesando archivo:', error);
      updateLoadingProgress(file.name, i + 1, files.length, `Error: ${error.message}`);
      await new Promise(resolve => setTimeout(resolve, 1000)); // Pausa para mostrar error
    }
  }
  
  // Limpiar timeout
  if (processingTimeout) {
    clearTimeout(processingTimeout);
    processingTimeout = null;
  }
  
  // Ocultar modal de carga si no está en segundo plano
  if (!isProcessingInBackground) {
    hideLoadingModal();
  }
  
  if (successCount > 0) {
    renderFilesList();
    updateSections();
    const message = isProcessingCancelled ? 
      `Procesamiento cancelado. ${successCount} archivo(s) procesado(s)` :
      `${successCount} archivo(s) procesado(s) exitosamente${errorCount > 0 ? `, ${errorCount} error(es)` : ''}`;
    showStatus(message, successCount > 0 ? 'success' : 'warning');
  } else if (errorCount > 0 && !isProcessingCancelled) {
    showStatus(`Error procesando archivos. Verifica que sean PDFs válidos.`, 'error');
  }
  
  // Limpiar el input para permitir reseleccionar el mismo archivo si es necesario
  pdfFilesInput.value = '';
  
  if (!isProcessingInBackground) {
    hideStatus();
  }
}

async function getFileInfo(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async function(e) {
      try {
        const typedArray = new Uint8Array(e.target.result);
        const loadingTask = pdfjsLib.getDocument({
          data: typedArray,
          cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
          cMapPacked: true
        });
        
        const pdf = await loadingTask.promise;
        const pageCount = pdf.numPages;
        
        // Generar previews de páginas con mejor manejo de errores
        const pagesPreviews = [];
        for (let i = 1; i <= pageCount; i++) {
          try {
            const page = await pdf.getPage(i);
            const viewport = page.getViewport({ scale: 0.4 });
            const canvas = document.createElement('canvas');
            const context = canvas.getContext('2d');
            canvas.height = viewport.height;
            canvas.width = viewport.width;
            
            const renderContext = {
              canvasContext: context,
              viewport: viewport
            };
            
            await page.render(renderContext).promise;
            const imageDataUrl = canvas.toDataURL('image/jpeg', 0.8);
            
            pagesPreviews.push({
              pageNumber: i,
              selected: true,
              preview: imageDataUrl,
              largePreview: null // Se generará cuando se necesite
            });
          } catch (error) {
            console.warn(`Error generando preview para página ${i}:`, error);
            pagesPreviews.push({
              pageNumber: i,
              selected: true,
              preview: null,
              largePreview: null
            });
          }
        }
        
        resolve({
          filename: file.name,
          pageCount: pageCount,
          size: formatFileSize(file.size),
          pages: pagesPreviews,
          pdfDocument: pdf // Guardar referencia al documento PDF
        });
      } catch (error) {
        console.error('Error cargando PDF:', error);
        reject(new Error(`No se pudo leer el archivo PDF: ${error.message}`));
      }
    };
    reader.onerror = () => reject(new Error('Error leyendo el archivo'));
    reader.readAsArrayBuffer(file);
  });
}

function renderFilesList() {
  filesList.innerHTML = '';
  
  filesArray.forEach((fileData, index) => {
    const fileItem = createFileItem(fileData, index);
    filesList.appendChild(fileItem);
  });
  
  // Inicializar Sortable para reordenar
  if (sortableInstance) {
    sortableInstance.destroy();
  }
  
  sortableInstance = new Sortable(filesList, {
    animation: 150,
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    onEnd: function(evt) {
      const item = filesArray.splice(evt.oldIndex, 1)[0];
      filesArray.splice(evt.newIndex, 0, item);
      renderFilesList();
      updateFinalPagesArray();
    }
  });
  
  updateFinalPagesArray();
}

function createFileItem(fileData, index) {
  const div = document.createElement('div');
  div.className = 'file-item fade-in';
  
  const selectedCount = fileData.selectedPages.length;
  const totalPages = fileData.info.pageCount;
  
  div.innerHTML = `
    <div class="file-header">
      <div class="drag-handle">
        <i class="fas fa-grip-vertical"></i>
      </div>
      <div class="file-info">
        <div class="file-name">
          <i class="fas fa-file-pdf"></i> ${fileData.info.filename}
        </div>
        <div class="file-details">
          ${selectedCount}/${totalPages} páginas seleccionadas • ${fileData.info.size}
        </div>
      </div>
      <div class="file-actions">
        <button type="button" class="btn btn-outline btn-small" onclick="window.editPages(${index})">
          <i class="fas fa-edit"></i> Editar Páginas
        </button>
        <button type="button" class="btn btn-danger btn-small" onclick="window.removeFile(${index})">
          <i class="fas fa-trash"></i> Eliminar
        </button>
      </div>
    </div>
  `;
  
  return div;
}

function editPages(fileIndex) {
  currentFileIndex = fileIndex;
  const fileData = filesArray[fileIndex];
  currentFilePages = [...fileData.info.pages];
  
  modalTitle.textContent = `Seleccionar páginas - ${fileData.info.filename}`;
  renderPagesGrid();
  showModal();
}

function renderPagesGrid() {
  pagesGrid.innerHTML = '';
  const fileData = filesArray[currentFileIndex];
  
  currentFilePages.forEach((page, index) => {
    const pageItem = document.createElement('div');
    pageItem.className = `page-item ${fileData.selectedPages.includes(page.pageNumber) ? 'selected' : ''}`;
    
    const previewContent = page.preview 
      ? `<img src="${page.preview}" alt="Página ${page.pageNumber}" style="width: 100%; height: 100%; object-fit: contain;">`
      : `<i class="fas fa-file-alt"></i>`;
    
    pageItem.innerHTML = `
      <div class="page-preview-container">
        <div class="page-preview" onclick="window.togglePageSelection(${page.pageNumber})">
          ${previewContent}
        </div>
        <button class="page-preview-btn" onclick="window.showLargePreview(${currentFileIndex}, ${page.pageNumber})" title="Ver página completa">
          <i class="fas fa-search-plus"></i>
        </button>
      </div>
      <div class="page-number">Página ${page.pageNumber}</div>
    `;
    
    pagesGrid.appendChild(pageItem);
  });
}

function togglePageSelection(pageNumber) {
  const fileData = filesArray[currentFileIndex];
  const index = fileData.selectedPages.indexOf(pageNumber);
  
  if (index > -1) {
    fileData.selectedPages.splice(index, 1);
  } else {
    fileData.selectedPages.push(pageNumber);
  }
  
  fileData.selectedPages.sort((a, b) => a - b);
  renderPagesGrid();
}

function selectAllPages() {
  const fileData = filesArray[currentFileIndex];
  fileData.selectedPages = currentFilePages.map(p => p.pageNumber);
  renderPagesGrid();
}

function deselectAllPages() {
  const fileData = filesArray[currentFileIndex];
  fileData.selectedPages = [];
  renderPagesGrid();
}

function savePageSelection() {
  renderFilesList();
  closePageModal();
}

// Hacer la función global para que sea accesible desde onclick
window.removeFile = function(index) {
  if (confirm('¿Estás seguro de que quieres eliminar este archivo?')) {
    filesArray.splice(index, 1);
    renderFilesList();
    updateSections();
  }
}

function updateSections() {
  if (filesArray.length > 0) {
    filesSection.style.display = 'block';
    outputSection.style.display = 'block';
    
    // Generar nombre sugerido
    if (!outputFilename.value) {
      const timestamp = new Date().toISOString().slice(0, 10);
      outputFilename.value = `documento_combinado_${timestamp}`;
    }
    
    // Crear o mostrar sección de orden final
    createFinalOrderSection();
  } else {
    filesSection.style.display = 'none';
    outputSection.style.display = 'none';
    if (finalOrderSection) {
      finalOrderSection.style.display = 'none';
    }
  }
}

// Función eliminada - ahora solo usamos editPages

window.editPages = function(fileIndex) {
  currentFileIndex = fileIndex;
  const fileData = filesArray[fileIndex];
  currentFilePages = [...fileData.info.pages];
  
  modalTitle.textContent = `Seleccionar páginas - ${fileData.info.filename}`;
  renderPagesGrid();
  showModal();
}

window.showLargePreview = function(fileIndex, pageNumber) {
  currentPreviewFileIndex = fileIndex;
  currentPreviewPageNumber = pageNumber;
  currentZoom = 1;
  
  const fileData = filesArray[fileIndex];
  const pageData = fileData.info.pages.find(p => p.pageNumber === pageNumber);
  
  largePreviewTitle.textContent = `${fileData.info.filename} - Página ${pageNumber}`;
  
  try {
    // Generar preview de alta calidad si no existe
    if (!pageData.largePreview) {
      showStatus('Generando vista previa de alta calidad...', 'info');
      generateLargePreview(fileData.info.pdfDocument, pageNumber).then(preview => {
        pageData.largePreview = preview;
        largePreviewImage.innerHTML = `<img src="${pageData.largePreview}" alt="Página ${pageNumber}" style="max-width: 100%; height: auto; transform: scale(${currentZoom});">`;
        updateZoomDisplay();
        showLargePreviewModal();
        hideStatus();
      });
    } else {
      largePreviewImage.innerHTML = `<img src="${pageData.largePreview}" alt="Página ${pageNumber}" style="max-width: 100%; height: auto; transform: scale(${currentZoom});">`;
      updateZoomDisplay();
      showLargePreviewModal();
    }
    
  } catch (error) {
    console.error('Error mostrando vista previa:', error);
    showStatus('Error generando vista previa de alta calidad', 'error');
  }
}

window.togglePageSelection = function(pageNumber) {
  const fileData = filesArray[currentFileIndex];
  const index = fileData.selectedPages.indexOf(pageNumber);
  
  if (index > -1) {
    fileData.selectedPages.splice(index, 1);
  } else {
    fileData.selectedPages.push(pageNumber);
  }
  
  fileData.selectedPages.sort((a, b) => a - b);
  renderPagesGrid();
}

window.selectAllPages = function() {
  const fileData = filesArray[currentFileIndex];
  fileData.selectedPages = currentFilePages.map(p => p.pageNumber);
  renderPagesGrid();
}

window.deselectAllPages = function() {
  const fileData = filesArray[currentFileIndex];
  fileData.selectedPages = [];
  renderPagesGrid();
}

window.savePageSelection = function() {
  renderFilesList();
  closePageModal();
}

window.closePageModal = function() {
  pageModal.classList.remove('show');
  document.body.style.overflow = 'auto';
}

window.closeLargePreview = function() {
  largePreviewModal.classList.remove('show');
  document.body.style.overflow = 'auto';
  currentZoom = 1;
  currentPreviewFileIndex = -1;
  currentPreviewPageNumber = -1;
}

window.zoomIn = function() {
  currentZoom = Math.min(currentZoom + 0.25, 3);
  updatePreviewZoom();
}

window.zoomOut = function() {
  currentZoom = Math.max(currentZoom - 0.25, 0.25);
  updatePreviewZoom();
}

// Función para actualizar el array de páginas finales
function updateFinalPagesArray() {
  finalPagesArray = [];
  
  filesArray.forEach((fileData, fileIndex) => {
    fileData.selectedPages.forEach(pageNum => {
      const pageInfo = fileData.info.pages.find(p => p.pageNumber === pageNum);
      if (pageInfo) {
        finalPagesArray.push({
          fileIndex: fileIndex,
          fileName: fileData.info.filename,
          pageNumber: pageNum,
          preview: pageInfo.preview,
          id: `${fileIndex}-${pageNum}` // ID único para cada página
        });
      }
    });
  });
  
  if (finalOrderSection && showFinalOrder) {
    renderFinalPagesList();
  }
}

// Función para crear la sección de orden final
function createFinalOrderSection() {
  if (!finalOrderSection) {
    finalOrderSection = document.createElement('section');
    finalOrderSection.className = 'final-order-section';
    finalOrderSection.innerHTML = `
      <div class="section-header">
        <h2><i class="fas fa-sort"></i> Orden Final del PDF</h2>
        <button type="button" id="toggleFinalOrder" class="btn btn-outline">
          <i class="fas fa-eye"></i> Mostrar Orden Final
        </button>
      </div>
      <div id="finalPagesContainer" style="display: none;">
        <div class="final-pages-controls">
          <p>Arrastra las páginas para cambiar el orden final del PDF combinado:</p>
        </div>
        <div id="finalPagesList" class="final-pages-list"></div>
      </div>
    `;
    
    // Insertar después de la sección de archivos
    filesSection.parentNode.insertBefore(finalOrderSection, outputSection);
    
    // Agregar event listener para el botón toggle
    const toggleBtn = document.getElementById('toggleFinalOrder');
    finalPagesList = document.getElementById('finalPagesList');
    const finalPagesContainer = document.getElementById('finalPagesContainer');
    
    toggleBtn.addEventListener('click', () => {
      showFinalOrder = !showFinalOrder;
      if (showFinalOrder) {
        finalPagesContainer.style.display = 'block';
        toggleBtn.innerHTML = '<i class="fas fa-eye-slash"></i> Ocultar Orden Final';
        updateFinalPagesArray();
        renderFinalPagesList();
      } else {
        finalPagesContainer.style.display = 'none';
        toggleBtn.innerHTML = '<i class="fas fa-eye"></i> Mostrar Orden Final';
      }
    });
  }
  
  finalOrderSection.style.display = 'block';
}

// Función para renderizar la lista de páginas finales
function renderFinalPagesList() {
  if (!finalPagesList) return;
  
  finalPagesList.innerHTML = '';
  
  finalPagesArray.forEach((pageData, index) => {
    const pageItem = document.createElement('div');
    pageItem.className = 'final-page-item';
    pageItem.dataset.pageId = pageData.id;
    
    const previewContent = pageData.preview 
      ? `<img src="${pageData.preview}" alt="Página ${pageData.pageNumber}" style="width: 100%; height: 100%; object-fit: contain;">`
      : `<i class="fas fa-file-alt"></i>`;
    
    pageItem.innerHTML = `
      <div class="final-page-drag-handle">
        <i class="fas fa-grip-vertical"></i>
      </div>
      <div class="final-page-preview-container">
        <div class="final-page-preview" onclick="window.showLargePreview(${pageData.fileIndex}, ${pageData.pageNumber})">
          ${previewContent}
        </div>
        <button class="final-page-preview-btn" onclick="window.showLargePreview(${pageData.fileIndex}, ${pageData.pageNumber})" title="Ver página completa">
          <i class="fas fa-search-plus"></i>
        </button>
      </div>
      <div class="final-page-info">
        <div class="final-page-title">${pageData.fileName}</div>
        <div class="final-page-number">Página ${pageData.pageNumber}</div>
        <div class="final-page-position">Posición ${index + 1}</div>
      </div>
    `;
    
    finalPagesList.appendChild(pageItem);
  });
  
  // Inicializar Sortable para las páginas finales
  if (finalPagesSortable) {
    finalPagesSortable.destroy();
  }
  
  finalPagesSortable = new Sortable(finalPagesList, {
    animation: 150,
    ghostClass: 'sortable-ghost',
    chosenClass: 'sortable-chosen',
    handle: '.final-page-drag-handle',
    onEnd: function(evt) {
      // Reordenar el array de páginas finales
      const item = finalPagesArray.splice(evt.oldIndex, 1)[0];
      finalPagesArray.splice(evt.newIndex, 0, item);
      renderFinalPagesList();
    }
  });
}

async function combinePDFs() {
  if (filesArray.length === 0) {
    showStatus('Por favor, selecciona al menos un archivo PDF.', 'error');
    return;
  }
  
  const filename = outputFilename.value.trim();
  if (!filename) {
    showStatus('Por favor, ingresa un nombre para el archivo final.', 'error');
    return;
  }
  
  // Verificar que al menos un archivo tenga páginas seleccionadas
  const hasSelectedPages = filesArray.some(fileData => fileData.selectedPages.length > 0);
  if (!hasSelectedPages) {
    showStatus('Por favor, selecciona al menos una página para combinar.', 'error');
    return;
  }
  
  combineBtn.disabled = true;
  combineBtn.innerHTML = '<div class="loading"><div class="spinner"></div> Combinando PDFs...</div>';
  
  try {
    const formData = new FormData();
    
    // Agregar archivos
    filesArray.forEach(fileData => {
      formData.append('pdfs', fileData.file);
    });
    
    // Usar el orden final si está disponible, sino usar el orden por archivo
    let pagesConfig;
    if (showFinalOrder && finalPagesArray.length > 0) {
      // Crear configuración basada en el orden final personalizado
      const filePageMap = new Map();
      finalPagesArray.forEach(pageData => {
        const fileIndex = pageData.fileIndex;
        if (!filePageMap.has(fileIndex)) {
          filePageMap.set(fileIndex, []);
        }
        filePageMap.get(fileIndex).push(pageData.pageNumber);
      });
      
      pagesConfig = filesArray.map((fileData, index) => ({
        selectedPages: filePageMap.get(index) || []
      }));
      
      // Agregar información del orden personalizado
      formData.append('customOrder', JSON.stringify(finalPagesArray.map(p => ({
        fileIndex: p.fileIndex,
        pageNumber: p.pageNumber
      }))));
    } else {
      // Usar configuración normal por archivo
      pagesConfig = filesArray.map(fileData => ({
        selectedPages: fileData.selectedPages
      }));
    }
    
    formData.append('pagesConfig', JSON.stringify(pagesConfig));
    formData.append('filename', filename);
    
    const response = await fetch('/api/combine-pdf', {
      method: 'POST',
      body: formData
    });
    
    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Error en el servidor');
    }
    
    const blob = await response.blob();
    downloadFile(blob, filename.endsWith('.pdf') ? filename : filename + '.pdf');
    
    showStatus('¡PDFs combinados exitosamente! Tu descarga ha comenzado.', 'success');
    
  } catch (error) {
    console.error('Error:', error);
    showStatus(`Error: ${error.message}`, 'error');
  } finally {
    combineBtn.disabled = false;
    combineBtn.innerHTML = '<i class="fas fa-magic"></i> Combinar PDFs';
  }
}

// Funciones de utilidad
function downloadFile(blob, filename) {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.URL.revokeObjectURL(url);
}

function formatFileSize(bytes) {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

function showStatus(message, type = 'info') {
  statusArea.textContent = message;
  statusArea.className = `status-area show ${type}`;
}

function hideStatus() {
  setTimeout(() => {
    statusArea.classList.remove('show');
  }, 3000);
}

function showModal() {
  pageModal.classList.add('show');
  document.body.style.overflow = 'hidden';
}

function closePageModal() {
  pageModal.classList.remove('show');
  document.body.style.overflow = 'auto';
}

// Cerrar modal al hacer clic fuera
pageModal.addEventListener('click', (e) => {
  if (e.target === pageModal) {
    closePageModal();
  }
});

// Funciones para vista previa grande
async function showLargePreview(fileIndex, pageNumber) {
  currentPreviewFileIndex = fileIndex;
  currentPreviewPageNumber = pageNumber;
  currentZoom = 1;
  
  const fileData = filesArray[fileIndex];
  const pageData = fileData.info.pages.find(p => p.pageNumber === pageNumber);
  
  largePreviewTitle.textContent = `${fileData.info.filename} - Página ${pageNumber}`;
  
  try {
    // Generar preview de alta calidad si no existe
    if (!pageData.largePreview) {
      showStatus('Generando vista previa de alta calidad...', 'info');
      pageData.largePreview = await generateLargePreview(fileData.info.pdfDocument, pageNumber);
      hideStatus();
    }
    
    largePreviewImage.innerHTML = `<img src="${pageData.largePreview}" alt="Página ${pageNumber}" style="max-width: 100%; height: auto; transform: scale(${currentZoom});">`;
    updateZoomDisplay();
    showLargePreviewModal();
    
  } catch (error) {
    console.error('Error mostrando vista previa:', error);
    showStatus('Error generando vista previa de alta calidad', 'error');
  }
}

async function generateLargePreview(pdfDocument, pageNumber) {
  const page = await pdfDocument.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 2.0 }); // Escala más alta para mejor calidad
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.height = viewport.height;
  canvas.width = viewport.width;
  
  await page.render({ canvasContext: context, viewport: viewport }).promise;
  return canvas.toDataURL('image/png', 1.0); // PNG para mejor calidad
}

function zoomIn() {
  currentZoom = Math.min(currentZoom + 0.25, 3);
  updatePreviewZoom();
}

function zoomOut() {
  currentZoom = Math.max(currentZoom - 0.25, 0.25);
  updatePreviewZoom();
}

function updatePreviewZoom() {
  const img = largePreviewImage.querySelector('img');
  if (img) {
    img.style.transform = `scale(${currentZoom})`;
    updateZoomDisplay();
  }
}

function updateZoomDisplay() {
  zoomLevel.textContent = `${Math.round(currentZoom * 100)}%`;
}

function showLargePreviewModal() {
  largePreviewModal.classList.add('show');
  document.body.style.overflow = 'hidden';
}

function closeLargePreview() {
  largePreviewModal.classList.remove('show');
  document.body.style.overflow = 'auto';
  currentZoom = 1;
  currentPreviewFileIndex = -1;
  currentPreviewPageNumber = -1;
}

// Cerrar modales al hacer clic fuera
pageModal.addEventListener('click', (e) => {
  if (e.target === pageModal) {
    closePageModal();
  }
});

largePreviewModal.addEventListener('click', (e) => {
  if (e.target === largePreviewModal) {
    closeLargePreview();
  }
});

// Cerrar modal con Escape
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (largePreviewModal.classList.contains('show')) {
      closeLargePreview();
    } else if (pageModal.classList.contains('show')) {
      closePageModal();
    }
  }
});

// Funciones para control de procesamiento
function cancelFileProcessing() {
  isProcessingCancelled = true;
  if (processingTimeout) {
    clearTimeout(processingTimeout);
    processingTimeout = null;
  }
  hideLoadingModal();
  showStatus('Procesamiento cancelado por el usuario', 'warning');
}

function continueInBackground() {
  isProcessingInBackground = true;
  hideLoadingModal();
  showStatus('Procesamiento continuando en segundo plano...', 'info');
}

// Funciones para modal de carga
function showLoadingModal() {
  loadingModal.classList.add('show');
  document.body.style.overflow = 'hidden';
  // Reset botones
  continueBackground.style.display = 'none';
}

function hideLoadingModal() {
  loadingModal.classList.remove('show');
  document.body.style.overflow = 'auto';
  // Reset botones
  continueBackground.style.display = 'none';
}

function updateLoadingProgress(fileName, current, total, status) {
  loadingFileName.textContent = fileName;
  loadingStatus.textContent = status;
  
  const percentage = Math.round((current / total) * 100);
  progressFill.style.width = `${percentage}%`;
  progressText.textContent = `${percentage}%`;
}

// Inicialización
document.addEventListener('DOMContentLoaded', () => {
  updateSections();
});
