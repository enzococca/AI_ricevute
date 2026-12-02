"""
Pre-elaborazione delle immagini degli scontrini.
"""



class OCRAgent:
    """Agente per l'ottimizzazione del riconoscimento del testo."""

    def __init__(self):
        self.preprocessing_methods = [
            self.enhance_contrast,
            self.denoise,
            self.sharpen
        ]

    def enhance_contrast(self, image):
        """Migliora il contrasto dell'immagine."""
        try:
            import cv2
            import numpy as np
            lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
            l, a, b = cv2.split(lab)
            clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
            cl = clahe.apply(l)
            limg = cv2.merge((cl, a, b))
            return cv2.cvtColor(limg, cv2.COLOR_LAB2BGR)
        except:
            return image

    def denoise(self, image):
        """Rimuove il rumore dall'immagine."""
        try:
            import cv2
            return cv2.fastNlMeansDenoisingColored(image, None, 10, 10, 7, 21)
        except:
            return image

    def sharpen(self, image):
        """Aumenta la nitidezza dell'immagine."""
        try:
            import cv2
            import numpy as np
            kernel = np.array([[0, -1, 0], [-1, 5, -1], [0, -1, 0]])
            return cv2.filter2D(image, -1, kernel)
        except:
            return image

    @staticmethod
    def load_image(image_path: str):
        """Legge un'immagine come array BGR. Supporta anche HEIC/HEIF (foto iPhone),
        anche se salvate con estensione .jpg/.png."""
        import cv2
        import numpy as np
        image = cv2.imread(image_path)
        if image is not None:
            return image
        try:
            from PIL import Image, ImageOps
            try:
                from pillow_heif import register_heif_opener
                register_heif_opener()
            except ImportError:
                pass
            with Image.open(image_path) as img:
                img = ImageOps.exif_transpose(img).convert("RGB")
                return cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
        except Exception:
            return None

    def optimize_image(self, image_path: str) -> str:
        """Ottimizza l'immagine per il riconoscimento del testo."""
        try:
            import cv2
            import os
            image = self.load_image(image_path)
            if image is None:
                raise ValueError(f"Impossibile leggere l'immagine: {image_path}")

            # Applica i metodi di preprocessing in sequenza
            for method in self.preprocessing_methods:
                image = method(image)

            # Salva l'immagine ottimizzata in una cartella temporanea
            import tempfile
            root, ext = os.path.splitext(os.path.basename(image_path))
            # Formati che OpenCV sa scrivere; tutto il resto (es. HEIC) diventa JPEG
            ext = ext.lower() if ext.lower() in (".jpg", ".jpeg", ".png", ".webp") \
                and cv2.imread(image_path) is not None else ".jpg"
            fd, optimized_path = tempfile.mkstemp(prefix=f"{root}_optimized_", suffix=ext)
            os.close(fd)
            if not cv2.imwrite(optimized_path, image):
                raise ValueError(f"Impossibile salvare l'immagine: {optimized_path}")
            return optimized_path
        except Exception as e:
            print(f"Errore nell'ottimizzazione dell'immagine: {str(e)}")
            return image_path

