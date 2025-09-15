const express = require("express");
const multer = require("multer");
const { PDFDocument } = require("pdf-lib");
const fs = require("fs");
const path = require("path");
const cors = require("cors");

const app = express();
const port = 3000;

// Configuración de Multer para la subida de archivos
const upload = multer({ dest: "uploads/" });

// Configurar CORS y middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Servir archivos estáticos (tu HTML y JS del front-end)
app.use(express.static("public"));

// Ruta para obtener información de páginas de un PDF
app.post("/api/pdf-info", upload.single("pdf"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No se ha subido ningún archivo PDF." });
    }

    const pdfBytes = fs.readFileSync(req.file.path);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    const pageCount = pdfDoc.getPageCount();
    
    // Limpiar archivo temporal
    fs.unlinkSync(req.file.path);
    
    res.json({ 
      pageCount,
      filename: req.file.originalname,
      pages: Array.from({ length: pageCount }, (_, i) => ({ 
        pageNumber: i + 1, 
        selected: true 
      }))
    });
  } catch (error) {
    console.error("Error al obtener información del PDF:", error);
    res.status(500).json({ error: "Error al procesar el PDF." });
  }
});

// Ruta para combinar PDFs con selección de páginas
app.post("/api/combine-pdf", upload.array("pdfs"), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: "No se han subido archivos." });
    }

    // Obtener configuración de páginas y nombre del archivo
    let pagesConfig = [];
    let customOrder = null;
    let outputFilename = "pdfs_combinados.pdf";
    
    if (req.body.pagesConfig) {
      try {
        pagesConfig = JSON.parse(req.body.pagesConfig);
      } catch (e) {
        return res.status(400).json({ error: "Configuración de páginas inválida." });
      }
    }
    
    if (req.body.customOrder) {
      try {
        customOrder = JSON.parse(req.body.customOrder);
      } catch (e) {
        return res.status(400).json({ error: "Orden personalizado inválido." });
      }
    }
    
    if (req.body.filename) {
      outputFilename = req.body.filename.endsWith('.pdf') ? req.body.filename : req.body.filename + '.pdf';
    }

    const pdfDoc = await PDFDocument.create();

    if (customOrder && customOrder.length > 0) {
      // Usar orden personalizado de páginas
      const loadedPdfs = [];
      
      // Cargar todos los PDFs primero
      for (let i = 0; i < req.files.length; i++) {
        const file = req.files[i];
        const pdfBytes = fs.readFileSync(file.path);
        const donorPdfDoc = await PDFDocument.load(pdfBytes);
        loadedPdfs.push(donorPdfDoc);
      }
      
      // Agregar páginas en el orden personalizado
      for (const pageOrder of customOrder) {
        const fileIndex = pageOrder.fileIndex;
        const pageNumber = pageOrder.pageNumber - 1; // Convertir a índice base 0
        
        if (fileIndex < loadedPdfs.length && pageNumber < loadedPdfs[fileIndex].getPageCount()) {
          const copiedPages = await pdfDoc.copyPages(loadedPdfs[fileIndex], [pageNumber]);
          copiedPages.forEach((page) => pdfDoc.addPage(page));
        }
      }
      
      // Limpiar archivos temporales
      req.files.forEach(file => fs.unlinkSync(file.path));
      
    } else {
      // Procesar cada archivo según la configuración normal
      for (let i = 0; i < req.files.length; i++) {
        const file = req.files[i];
        const fileConfig = pagesConfig[i] || { selectedPages: [] };
        
        const pdfBytes = fs.readFileSync(file.path);
        const donorPdfDoc = await PDFDocument.load(pdfBytes);
        
        // Si no hay páginas específicas seleccionadas, tomar todas
        const pagesToCopy = fileConfig.selectedPages && fileConfig.selectedPages.length > 0 
          ? fileConfig.selectedPages.map(p => p - 1) // Convertir a índice base 0
          : donorPdfDoc.getPageIndices();
        
        const copiedPages = await pdfDoc.copyPages(donorPdfDoc, pagesToCopy);
        copiedPages.forEach((page) => pdfDoc.addPage(page));

        // Eliminar archivo temporal
        fs.unlinkSync(file.path);
      }
    }

    // Guardar con configuraciones de alta calidad
    const combinedPdfBytes = await pdfDoc.save({
      useObjectStreams: false,
      addDefaultPage: false,
      objectsPerTick: 50,
      updateFieldAppearances: false
    });

    // Enviar PDF combinado
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${outputFilename}"`
    );
    res.send(Buffer.from(combinedPdfBytes));
  } catch (error) {
    console.error("Error al combinar los PDFs:", error);
    res.status(500).json({ error: "Error interno del servidor." });
  }
});

// Iniciar el servidor
app.listen(port, () => {
  console.log(`Servidor de PDFs escuchando en http://localhost:${port}`);
});
