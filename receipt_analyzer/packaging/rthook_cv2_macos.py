# Runtime hook PyInstaller (solo macOS .app).
# Nel bundle i file Python di cv2 stanno in Contents/Resources mentre sys.path[0]
# è Contents/Frameworks: il loader di OpenCV non riconosce il caso e va in
# ricorsione. Questo flag ufficiale gli fa mettere la sua cartella in testa a sys.path.
import sys

sys.OpenCV_REPLACE_SYS_PATH_0 = True
