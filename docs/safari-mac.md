# Safari for Mac

The Safari build opens the assistant in a separate window connected to the form tab that was active when the toolbar button was clicked. Keep the form tab open and position the assistant beside Safari. If window creation fails, the assistant opens in a tab instead.

## Build and package

From `extension` run

```sh
npm ci
npm run build:safari
```

On a Mac with Xcode installed, run the following from the repository root, replacing the bundle identifier with one you own.

```sh
xcrun safari-web-extension-packager "$PWD/extension/dist-safari" --macos-only --swift --app-name VoiceForm --bundle-identifier com.example.voiceform --project-location "$PWD/safari-mac" --copy-resources
```

Open the generated Xcode project, select your development team, and run the macOS app. Enable VoiceForm in Safari Settings → Extensions. For local development, Safari may also require enabling unsigned extensions in its developer settings. See [Apple’s packaging guide](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari) and [running guide](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension).

Rebuild the web extension and repeat packaging into a new project location or update the Xcode project's extension resources after source changes. The `--copy-resources` option copies the files.

## Verify on Mac

1. Open the demo form over HTTP or HTTPS and allow the extension on that website.
2. Click the toolbar icon. Check that the assistant opens and remains connected to the form tab.
3. Press Start, allow microphone access if prompted, and check speech recognition, the listening chime, and spoken prompts.
4. Fill and submit the form. Verify the visible confirmation and repeat with typed answers if recognition is unavailable.

The Safari build and automated tests can run on Windows. Safari microphone and speech recognition behavior, Xcode packaging, and end-to-end operation require a Mac for verification. If recognition is unavailable in the extension window, typed answers remain available.
