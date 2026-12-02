# -*- mode: python ; coding: utf-8 -*-
# Build:  pyinstaller --noconfirm AnalizzatoreScontrini.spec
# Output: Windows -> dist/AnalizzatoreScontrini.exe (un unico file)
#         macOS   -> dist/AnalizzatoreScontrini.app

import sys

from PyInstaller.utils.hooks import collect_all, collect_submodules

datas = [("fonts", "fonts")]
binaries = []
hiddenimports = []

# Pacchetti con dati/plugin caricati dinamicamente
for pkg in ("langchain_openai", "langchain_core", "tiktoken", "tiktoken_ext",
            "pillow_heif", "fpdf", "arabic_reshaper", "forex_python"):
    d, b, h = collect_all(pkg)
    datas += d
    binaries += b
    hiddenimports += h

hiddenimports += collect_submodules("watchdog.observers")

a = Analysis(
    ["main.py"],
    pathex=["."],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    runtime_hooks=["packaging/rthook_cv2_macos.py"] if sys.platform == "darwin" else [],
    # Non servono all'app e appesantiscono molto l'eseguibile
    excludes=["tkinter", "matplotlib", "IPython", "jupyter", "pytest",
              "PyQt5.QtWebEngineWidgets", "PyQt5.QtWebEngineCore", "PyQt5.QtQml",
              "PyQt5.QtQuick", "PyQt5.QtMultimedia", "PyQt5.Qt3DCore",
              # RAG opzionale (PyTorch, MinerU): solo esecuzione da sorgente
              "raganything", "lightrag", "mineru", "magic_pdf", "torch",
              "torchvision", "transformers"],
    noarchive=False,
)
pyz = PYZ(a.pure)

if sys.platform == "darwin":
    # macOS: app bundle (cartella) -> dist/AnalizzatoreScontrini.app
    exe = EXE(
        pyz,
        a.scripts,
        [],
        exclude_binaries=True,
        name="AnalizzatoreScontrini",
        debug=False,
        strip=False,
        upx=False,
        console=False,
    )
    coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False,
                   name="AnalizzatoreScontrini")
    app = BUNDLE(
        coll,
        name="AnalizzatoreScontrini.app",
        bundle_identifier="local.analizzatore.scontrini",
        info_plist={
            "CFBundleDisplayName": "Analizzatore Scontrini",
            "CFBundleShortVersionString": "1.0.0",
            "NSHighResolutionCapable": True,
        },
    )
else:
    # Windows/Linux: un unico eseguibile
    exe = EXE(
        pyz,
        a.scripts,
        a.binaries,
        a.datas,
        [],
        name="AnalizzatoreScontrini",
        debug=False,
        strip=False,
        upx=False,
        runtime_tmpdir=None,
        console=False,
    )
