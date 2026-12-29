# FLUX Capture

FLUX Capture sends links and detected media to the local FLUX queue from Brave, Chrome or Edge.

## Install and pair

1. Download [FLUX Capture 3.0.0](https://github.com/0xakikp/flux/releases/download/v3.0.0/FLUX-Capture-3.0.0.zip) and unzip it to a folder you will keep. The desktop app also offers **Settings › Browser › Set up › Show extension folder**.
2. Open `chrome://extensions`, `brave://extensions` or `edge://extensions` in your browser. Enable **Developer mode**, choose **Load unpacked**, and select the folder containing `manifest.json`.
3. With FLUX running, open the FLUX Capture popup and select **Connect to FLUX**. Match its code with the request in FLUX and approve it. You can also approve the code with [`flx clients approve <code>`](CLI.md).

## Send a download

Right-click a link and choose **Download with FLUX**, send the current tab from the popup, or pick a detected stream in the popup. The player button and automatic link capture can be configured in the extension settings.

Turn on **Share site session** only for a source that needs sign-in. FLUX Capture asks for browser permission and sends applicable cookies for the selected site to the local engine. [Browser capture and routing details](NETWORK_PRIVACY.md)

## Manage the connection

Open **Settings › Browser** in FLUX to see or disconnect paired extensions. If a paired engine fails verification, the popup keeps the current pairing and offers **Pair again** for an intentional replacement. Keep FLUX open while you connect, and approve only the code shown in your own popup.

To update the extension, replace the contents of the unpacked folder with the newer release and use **Reload** on the browser’s extensions page. Moving the folder can change the extension ID and require pairing again.
