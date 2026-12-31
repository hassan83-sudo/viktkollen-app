// Customer text and visual guides for the "Camera privacy indicator" card in
// Tips & Updates (Important information). English by default, Swedish when the
// app language is Swedish. The illustrations and videos in
// public/guides/camera/ are generated (see the sprint notes) and are in English.
// Nothing is loaded until the customer opens Visual guides, chooses a device
// and opens one guide.
export const CAMERA_GUIDE_MEDIA_VERSION = '20261231'
export const CAMERA_GUIDE_DEVICES = Object.freeze(['iphone-face-id', 'iphone-home-button', 'samsung-galaxy', 'android'])
export const CAMERA_GUIDE_TOPICS = Object.freeze(['reopen', 'indicator', 'restart'])
export const CAMERA_GUIDE_PLATFORM = Object.freeze({
  'iphone-face-id': 'ios',
  'iphone-home-button': 'ios',
  'samsung-galaxy': 'samsung',
  android: 'android',
})
// Intrinsic size of every step image, so the page keeps its height while an
// image loads (no layout shift while scrolling).
export const CAMERA_GUIDE_IMAGE_SIZE = Object.freeze({ width: 760, height: 1360 })

export const CAMERA_INDICATOR_COPY = Object.freeze({
  "en": {
    "title": "Camera privacy indicator",
    "summary": "Learn what the camera indicator means on your device.",
    "intro": [
      "The green indicator on your phone shows when the camera is being accessed.",
      "On iPhone, we recommend using InfoOnTheGo in Safari or through a Home Screen shortcut with Open as Web App turned off, instead of installed web app mode."
    ],
    "stepsTitle": "If the green indicator remains visible when you are not using the camera, try the following:",
    "steps": [
      "Close InfoOnTheGo completely (from the app switcher), then open it again in your browser.",
      "Check Control Center or the quick panel to see which app is using or has recently used the camera.",
      "Restart your phone.",
      "Use InfoOnTheGo in your browser instead of installed web app mode.",
      "If the issue continues, contact Customer Service."
    ],
    "contact": "Contact Customer Service",
    "visual": {
      "title": "Visual guides",
      "hidden": "Guides are hidden until opened.",
      "chooseDevice": "Choose your device",
      "devices": {
        "iphone-face-id": "iPhone with Face ID",
        "iphone-home-button": "iPhone with a Home button",
        "samsung-galaxy": "Samsung Galaxy",
        "android": "Other Android phones"
      },
      "guides": {
        "reopen": "Close and reopen the app",
        "indicator": "Check the camera indicator",
        "restart": "Restart your phone"
      },
      "about": {
        "ios": "On iPhone, a green dot means the camera is in use (or the camera and microphone together). An orange dot means only the microphone is in use. Control Center shows which app is using them, or used them recently. If you added InfoOnTheGo to the Home Screen, turn off Open as Web App, or open the site in Safari instead of standalone web app mode.",
        "samsung": "On Samsung Galaxy phones, a green icon or dot at the top right shows that the camera or microphone is in use. Open the quick panel and tap the indicator to see which app.",
        "android": "On Android 12 and later, a green icon at the top right shows that the camera or microphone is in use. Open Quick Settings and tap it to see which app. Older Android versions may not show an indicator."
      },
      "appName": "The name shown is the app that uses the camera. If you use InfoOnTheGo in a browser, your phone may show the browser, such as Safari or Chrome, another app or a system label – not necessarily InfoOnTheGo.",
      "media": {
        "ios": "The media player in Control Center does not show camera activity.",
        "samsung": "Media controls in the quick panel do not show camera activity.",
        "android": "Media controls in Quick Settings do not show camera activity."
      },
      "illustration": "Illustration – your screen may look slightly different.",
      "stepOf": "Step {n} of {total}",
      "counter": "{n} / {total}",
      "previous": "Previous",
      "next": "Next",
      "enlarge": "tap to enlarge",
      "video": "Watch video (optional)",
      "videoLabel": "Video guide",
      "steps": {
        "iphone-face-id": {
          "reopen": [
            {
              "title": "Open the App Switcher",
              "text": "Swipe up from the bottom of the screen and pause in the middle."
            },
            {
              "title": "Close InfoOnTheGo",
              "text": "Swipe the InfoOnTheGo preview up and off the screen. If you use InfoOnTheGo in Safari, close Safari instead."
            },
            {
              "title": "Open InfoOnTheGo again",
              "text": "Tap the InfoOnTheGo icon on your Home Screen, or open it again in your browser."
            }
          ],
          "indicator": [
            {
              "title": "Look for the dot",
              "text": "A green dot at the top right means the camera is in use. An orange dot means only the microphone is in use."
            },
            {
              "title": "Open Control Center",
              "text": "Swipe down from the top-right corner. A green field at the top shows that the camera or microphone is in use or was used recently.",
              "edited": true
            },
            {
              "title": "See which app it is",
              "text": "Tap the green field to see which app it is. It may be Safari, another app or a system label – not necessarily InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Press and hold two buttons",
              "text": "Press and hold the side button and either volume button until the power-off slider appears."
            },
            {
              "title": "Drag the slider",
              "text": "Drag the slider to the right, then wait about 30 seconds for your iPhone to turn off."
            },
            {
              "title": "Turn your iPhone on",
              "text": "Press and hold the side button until the Apple logo appears."
            }
          ]
        },
        "iphone-home-button": {
          "reopen": [
            {
              "title": "Open the App Switcher",
              "text": "Double-click the Home button."
            },
            {
              "title": "Close InfoOnTheGo",
              "text": "Swipe the InfoOnTheGo preview up and off the screen. If you use InfoOnTheGo in Safari, close Safari instead."
            },
            {
              "title": "Open InfoOnTheGo again",
              "text": "Tap the InfoOnTheGo icon on your Home Screen, or open it again in your browser."
            }
          ],
          "indicator": [
            {
              "title": "Look for the dot",
              "text": "A green dot in the status bar means the camera is in use. An orange dot means only the microphone is in use."
            },
            {
              "title": "Open Control Center",
              "text": "Swipe up from the bottom edge of the screen. The app that is using or recently used the camera or microphone is shown at the top."
            },
            {
              "title": "See which app it is",
              "text": "Tap the name at the top to see the details. It may be Safari, another app or a system label – not necessarily InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Press and hold the side button",
              "text": "Press and hold the side button until the power-off slider appears. On older models, use the top button."
            },
            {
              "title": "Drag the slider",
              "text": "Drag the slider to the right, then wait about 30 seconds for your iPhone to turn off."
            },
            {
              "title": "Turn your iPhone on",
              "text": "Press and hold the side button (or top button) until the Apple logo appears."
            }
          ]
        },
        "samsung-galaxy": {
          "reopen": [
            {
              "title": "Open Recent apps",
              "text": "Tap the Recent apps button. If you use swipe gestures, swipe up from the bottom and hold."
            },
            {
              "title": "Close InfoOnTheGo",
              "text": "Swipe the InfoOnTheGo preview up, or tap Close all. If you use InfoOnTheGo in a browser, close the browser instead."
            },
            {
              "title": "Open InfoOnTheGo again",
              "text": "Tap the InfoOnTheGo icon on your Home screen, or open it again in your browser."
            }
          ],
          "indicator": [
            {
              "title": "Look for the indicator",
              "text": "A green icon or dot at the top right means the camera or microphone is in use. The icon shows which one."
            },
            {
              "title": "Open the quick panel",
              "text": "Swipe down from the top of the screen. The privacy indicator appears at the top right."
            },
            {
              "title": "See which app it is",
              "text": "Tap the indicator to see which app is using or recently used the camera or microphone. It may be Samsung Internet, Chrome or another app – not necessarily InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Open the power menu",
              "text": "Press and hold the side key and the volume down key together. You can also tap the power icon in the quick panel."
            },
            {
              "title": "Tap Restart",
              "text": "Tap Restart in the power menu."
            },
            {
              "title": "Confirm",
              "text": "Tap Restart again. Your phone turns off and starts again by itself."
            }
          ]
        },
        "android": {
          "reopen": [
            {
              "title": "Open recent apps",
              "text": "Swipe up from the bottom, hold, then let go. With button navigation, tap the square Recents button."
            },
            {
              "title": "Close InfoOnTheGo",
              "text": "Swipe the InfoOnTheGo preview up. If you use InfoOnTheGo in a browser, close the browser instead."
            },
            {
              "title": "Open InfoOnTheGo again",
              "text": "Tap the InfoOnTheGo icon on your Home screen, or open it again in your browser."
            }
          ],
          "indicator": [
            {
              "title": "Look for the indicator",
              "text": "On Android 12 and later, a green icon appears at the top right when an app uses the camera or microphone. After a few seconds it becomes a small green dot."
            },
            {
              "title": "Open Quick Settings",
              "text": "Swipe down from the top of the screen and tap the green privacy indicator at the top right."
            },
            {
              "title": "See which app it is",
              "text": "The list shows which app is using or recently used the camera or microphone. It may be Chrome or another app – not necessarily InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Open the power menu",
              "text": "Press and hold the power button. On some phones, press the power button and volume up together."
            },
            {
              "title": "Tap Restart",
              "text": "Tap Restart. The menu can look slightly different depending on the phone brand."
            },
            {
              "title": "Wait for the restart",
              "text": "Your phone turns off and starts again by itself."
            }
          ]
        }
      },
      "edited": "Edited illustration from a real screenshot – buttons and operator details removed. Your screen may look slightly different."
    }
  },
  "sv": {
    "title": "Kamerans integritetsindikator",
    "summary": "Läs vad kameraindikatorn betyder på din enhet.",
    "intro": [
      "Den gröna indikatorn på din mobil visar när kameran används.",
      "På iPhone rekommenderar vi att du använder InfoOnTheGo i Safari eller via en genväg på hemskärmen med Open as Web App avstängt, i stället för installerat webbappsläge."
    ],
    "stepsTitle": "Om den gröna indikatorn fortsätter att synas när du inte använder kameran, prova följande:",
    "steps": [
      "Stäng InfoOnTheGo helt (från appväxlaren) och öppna den igen i webbläsaren.",
      "Öppna Kontrollcenter eller snabbpanelen och se vilken app som använder eller nyligen har använt kameran.",
      "Starta om mobilen.",
      "Använd InfoOnTheGo i webbläsaren i stället för installerat webbappsläge.",
      "Om problemet kvarstår, kontakta kundtjänst."
    ],
    "contact": "Kontakta kundtjänst",
    "visual": {
      "title": "Bild- och videoguider",
      "hidden": "Guiderna visas först när du öppnar dem.",
      "chooseDevice": "Välj din enhet",
      "devices": {
        "iphone-face-id": "iPhone med Face ID",
        "iphone-home-button": "iPhone med hemknapp",
        "samsung-galaxy": "Samsung Galaxy",
        "android": "Andra Android-mobiler"
      },
      "guides": {
        "reopen": "Stäng och öppna appen igen",
        "indicator": "Kontrollera kameraindikatorn",
        "restart": "Starta om mobilen"
      },
      "about": {
        "ios": "På iPhone betyder en grön prick att kameran används (eller kameran och mikrofonen samtidigt). En orange prick betyder att bara mikrofonen används. Kontrollcenter visar vilken app som använder dem eller nyligen har använt dem. Om du har lagt till InfoOnTheGo på hemskärmen, stäng av Open as Web App, eller öppna sajten i Safari i stället för fristående webbappsläge.",
        "samsung": "På Samsung Galaxy visar en grön symbol eller prick uppe till höger att kameran eller mikrofonen används. Öppna snabbpanelen och tryck på indikatorn för att se vilken app.",
        "android": "På Android 12 och senare visar en grön symbol uppe till höger att kameran eller mikrofonen används. Öppna snabbinställningarna och tryck på den för att se vilken app. Äldre Android-versioner visar kanske ingen indikator."
      },
      "appName": "Namnet som visas är appen som använder kameran. Om du använder InfoOnTheGo i en webbläsare kan mobilen visa webbläsaren, till exempel Safari eller Chrome, en annan app eller en systemetikett – inte nödvändigtvis InfoOnTheGo.",
      "media": {
        "ios": "Mediespelaren i Kontrollcenter visar inte kameraaktivitet.",
        "samsung": "Mediekontrollerna i snabbpanelen visar inte kameraaktivitet.",
        "android": "Mediekontrollerna i snabbinställningarna visar inte kameraaktivitet."
      },
      "illustration": "Illustration – din skärm kan se lite annorlunda ut.",
      "stepOf": "Steg {n} av {total}",
      "counter": "{n} / {total}",
      "previous": "Föregående",
      "next": "Nästa",
      "enlarge": "tryck för att förstora",
      "video": "Se video (valfritt)",
      "videoLabel": "Videoguide",
      "steps": {
        "iphone-face-id": {
          "reopen": [
            {
              "title": "Öppna appväxlaren",
              "text": "Svep uppåt från skärmens nederkant och stanna en stund mitt på skärmen."
            },
            {
              "title": "Stäng InfoOnTheGo",
              "text": "Svep InfoOnTheGo-förhandsvisningen uppåt och bort från skärmen. Om du använder InfoOnTheGo i Safari stänger du Safari i stället."
            },
            {
              "title": "Öppna InfoOnTheGo igen",
              "text": "Tryck på InfoOnTheGo-symbolen på hemskärmen, eller öppna appen igen i webbläsaren."
            }
          ],
          "indicator": [
            {
              "title": "Leta efter pricken",
              "text": "En grön prick uppe till höger betyder att kameran används. En orange prick betyder att bara mikrofonen används."
            },
            {
              "title": "Öppna Kontrollcenter",
              "text": "Svep nedåt från det övre högra hörnet. Ett grönt fält högst upp visar att kameran eller mikrofonen används eller nyligen har använts.",
              "edited": true
            },
            {
              "title": "Se vilken app det är",
              "text": "Tryck på det gröna fältet för att se vilken app det är. Det kan vara Safari, en annan app eller en systemetikett – inte nödvändigtvis InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Håll in två knappar",
              "text": "Håll in sidoknappen och en av volymknapparna tills reglaget för att stänga av visas."
            },
            {
              "title": "Dra reglaget",
              "text": "Dra reglaget åt höger och vänta cirka 30 sekunder tills din iPhone har stängts av."
            },
            {
              "title": "Slå på din iPhone",
              "text": "Håll in sidoknappen tills Apple-logotypen visas."
            }
          ]
        },
        "iphone-home-button": {
          "reopen": [
            {
              "title": "Öppna appväxlaren",
              "text": "Dubbelklicka på hemknappen."
            },
            {
              "title": "Stäng InfoOnTheGo",
              "text": "Svep InfoOnTheGo-förhandsvisningen uppåt och bort från skärmen. Om du använder InfoOnTheGo i Safari stänger du Safari i stället."
            },
            {
              "title": "Öppna InfoOnTheGo igen",
              "text": "Tryck på InfoOnTheGo-symbolen på hemskärmen, eller öppna appen igen i webbläsaren."
            }
          ],
          "indicator": [
            {
              "title": "Leta efter pricken",
              "text": "En grön prick i statusfältet betyder att kameran används. En orange prick betyder att bara mikrofonen används."
            },
            {
              "title": "Öppna Kontrollcenter",
              "text": "Svep uppåt från skärmens nederkant. Appen som använder eller nyligen har använt kameran eller mikrofonen visas högst upp."
            },
            {
              "title": "Se vilken app det är",
              "text": "Tryck på namnet högst upp för att se detaljerna. Det kan vara Safari, en annan app eller en systemetikett – inte nödvändigtvis InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Håll in sidoknappen",
              "text": "Håll in sidoknappen tills reglaget för att stänga av visas. På äldre modeller använder du knappen upptill."
            },
            {
              "title": "Dra reglaget",
              "text": "Dra reglaget åt höger och vänta cirka 30 sekunder tills din iPhone har stängts av."
            },
            {
              "title": "Slå på din iPhone",
              "text": "Håll in sidoknappen (eller knappen upptill) tills Apple-logotypen visas."
            }
          ]
        },
        "samsung-galaxy": {
          "reopen": [
            {
              "title": "Öppna Senaste appar",
              "text": "Tryck på knappen Senaste appar. Om du använder svepgester sveper du uppåt från nederkanten och håller kvar."
            },
            {
              "title": "Stäng InfoOnTheGo",
              "text": "Svep InfoOnTheGo-förhandsvisningen uppåt, eller tryck på Stäng alla. Om du använder InfoOnTheGo i en webbläsare stänger du webbläsaren i stället."
            },
            {
              "title": "Öppna InfoOnTheGo igen",
              "text": "Tryck på InfoOnTheGo-symbolen på startskärmen, eller öppna appen igen i webbläsaren."
            }
          ],
          "indicator": [
            {
              "title": "Leta efter indikatorn",
              "text": "En grön symbol eller prick uppe till höger betyder att kameran eller mikrofonen används. Symbolen visar vilken."
            },
            {
              "title": "Öppna snabbpanelen",
              "text": "Svep nedåt från skärmens överkant. Integritetsindikatorn visas uppe till höger."
            },
            {
              "title": "Se vilken app det är",
              "text": "Tryck på indikatorn för att se vilken app som använder eller nyligen har använt kameran eller mikrofonen. Det kan vara Samsung Internet, Chrome eller en annan app – inte nödvändigtvis InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Öppna strömmenyn",
              "text": "Håll in sidoknappen och volym ned samtidigt. Du kan också trycka på strömsymbolen i snabbpanelen."
            },
            {
              "title": "Tryck på Starta om",
              "text": "Tryck på Starta om i strömmenyn."
            },
            {
              "title": "Bekräfta",
              "text": "Tryck på Starta om igen. Mobilen stängs av och startar sedan igen av sig själv."
            }
          ]
        },
        "android": {
          "reopen": [
            {
              "title": "Öppna senaste appar",
              "text": "Svep uppåt från nederkanten, håll kvar och släpp. Med knappnavigering trycker du på den fyrkantiga knappen för senaste appar."
            },
            {
              "title": "Stäng InfoOnTheGo",
              "text": "Svep InfoOnTheGo-förhandsvisningen uppåt. Om du använder InfoOnTheGo i en webbläsare stänger du webbläsaren i stället."
            },
            {
              "title": "Öppna InfoOnTheGo igen",
              "text": "Tryck på InfoOnTheGo-symbolen på startskärmen, eller öppna appen igen i webbläsaren."
            }
          ],
          "indicator": [
            {
              "title": "Leta efter indikatorn",
              "text": "På Android 12 och senare visas en grön symbol uppe till höger när en app använder kameran eller mikrofonen. Efter några sekunder blir den en liten grön prick."
            },
            {
              "title": "Öppna snabbinställningarna",
              "text": "Svep nedåt från skärmens överkant och tryck på den gröna integritetsindikatorn uppe till höger."
            },
            {
              "title": "Se vilken app det är",
              "text": "Listan visar vilken app som använder eller nyligen har använt kameran eller mikrofonen. Det kan vara Chrome eller en annan app – inte nödvändigtvis InfoOnTheGo."
            }
          ],
          "restart": [
            {
              "title": "Öppna strömmenyn",
              "text": "Håll in strömknappen. På vissa mobiler håller du in strömknappen och volym upp samtidigt."
            },
            {
              "title": "Tryck på Starta om",
              "text": "Tryck på Starta om. Menyn kan se lite olika ut beroende på mobilens märke."
            },
            {
              "title": "Vänta på omstarten",
              "text": "Mobilen stängs av och startar sedan igen av sig själv."
            }
          ]
        }
      },
      "edited": "Bearbetad illustration från en riktig skärmbild – knappar och operatörsuppgifter borttagna. Din skärm kan se lite annorlunda ut."
    }
  }
})

export function cameraIndicatorCopy(language) {
  return String(language || '').toLowerCase().startsWith('sv') ? CAMERA_INDICATOR_COPY.sv : CAMERA_INDICATOR_COPY.en
}

// Fills {n} and {total} in a short label.
export function guideLabel(template, n, total) {
  return template.replace('{n}', String(n)).replace('{total}', String(total))
}

// Address of a camera guide file, with the media version so a changed file is
// not taken from an old cache.
export function cameraGuideFile(name) {
  return `/guides/camera/${name}?v=${CAMERA_GUIDE_MEDIA_VERSION}`
}
