# Script to Video: AI setup guide

## What changed
The built-in cartoon engine can only draw things it has drawings for. The new **AI pictures** section (section 3 in the tool) fixes that:

1. An AI **reads the whole script** and writes a **character and place sheet**: skin tone, clothes, colours, jewellery, props. You can edit every word.
2. It plans **camera shots** (wide, close-up, and so on), usually 3 to 5 per scene.
3. A picture AI **paints one picture per shot**. Each prompt repeats the same character and place text, which keeps Laila and Majnu looking alike across scenes.
4. The video **moves a camera over each picture** (push-in, pan, pull-out) with crossfades, your voice, and word-by-word subtitles.
5. You can **edit any prompt, regenerate any picture (↻), or upload your own image (⬆)**. Pictures are saved in your browser.
6. **Character photos:** upload a photo on a character card. A vision AI describes the person in words and adds that to the character sheet. This is not face cloning. The description steers the paintings.

The old cartoon engine stays as the fallback when no AI is connected.

## Free setup (about 10 minutes, no credit card)
This uses **Cloudflare Workers AI**. Its free plan includes a daily allowance (10,000 "neurons" per day when I checked; confirm in your dashboard). That covers a text model for planning and the FLUX image model for pictures, roughly a hundred or more pictures a day. That is several 10-scene videos per day.

1. Make a free account at dash.cloudflare.com.
2. Go to **Workers & Pages → Create → Create Worker**. Name it (for example `story-ai`) and deploy.
3. Click **Edit code**, delete the sample, paste the whole of `cloudflare-worker.js`, and **Deploy**.
4. Open the Worker's **Settings → Bindings → Add → Workers AI**. Set the variable name to exactly `AI`, then save.
5. (Optional, recommended) Under **Settings → Variables and Secrets**, add:
   - `APP_TOKEN` = a password you choose.
   - `ALLOWED_ORIGIN` = `https://a2zrcm.co.in`
6. Copy the Worker address (`https://story-ai.YOURNAME.workers.dev`).
7. In the tool, open **3. AI pictures**. Set both dropdowns to *My free Cloudflare Worker*, paste the address (and the password if you set one), and press **Test connection**. You should see a test picture.
8. Press **1. Plan story with AI**, check and edit the characters, press **2. Paint all pictures**, then generate the voice and export.

If the free daily allowance runs out, the next pictures fail with an error. Press ↻ the next day, or move to a paid option below. Beyond the free allowance, Workers AI is pay-as-you-go.

### Other options in the same dropdowns
| Option | Cost | Notes |
|---|---|---|
| Cloudflare Worker | Free daily allowance | Best free option. Your keys stay on the server. |
| OpenAI-compatible service | Pay per use, or a free tier | Text: Google Gemini (free tier, base address `https://generativelanguage.googleapis.com/v1beta/openai`), Groq, OpenRouter. Pictures: OpenAI `gpt-image-1`, Together FLUX. Keys are stored in your browser, so use your own device. |
| Pollinations | Free, no key | Roughly one picture every 45 seconds and lower limits. Fine for testing only. |
| Offline demo | Free | Placeholder pictures, just to try the tool. |

Gemini's image generation through the API is not free. Use Gemini for the text part only.

## Free animation upgrade (3D camera + living effects)
- **3D camera depth:** the browser estimates a depth map for every picture (Depth Anything V2 small, via transformers.js) and moves the camera through it, so near things shift against far things. The first run downloads the model (tens of MB, up to about 100 MB, then cached). If a device cannot run it, the tool falls back to a simple depth guess. Untick the box to use the flat camera.
- **Living effects:** mist, fireflies, petals, rain, snow, embers, light rays or sparkles, chosen from each shot's words. Untick to turn off.

## Free-allowance card
Section 3 shows **"Free AI left today"**: an estimate of the 10,000 daily free units, counted by your browser (text calls use the Worker's own count, each picture is about 58). It resets at 00:00 UTC (5:30 am India). Before painting it warns if the run needs more than what is left. It cannot see use from other devices; the exact number is in the Cloudflare dashboard (Workers AI).

## Telugu voice (cloud)
Kokoro, the built-in voice, has no Telugu. The voice list now has a **Telugu** group that uses Sarvam AI's Bulbul voices through your Worker, so the key never touches the browser.
1. Sign up at dashboard.sarvam.ai and create an API key (new accounts get some free credit; after that it is paid, so check their pricing page).
2. In the Worker: **Settings → Variables and Secrets → Add → Secret**, name `SARVAM_KEY`, value = your key. Paste the new `cloudflare-worker.js` and Deploy.
3. In the tool pick a voice like "తెలుగు: Kavya" and press Generate voice-over.
Write the script in **Telugu letters** (not English letters) for a natural voice. The AI planner still writes the picture prompts in English. Voice generation for Telugu needs internet. English and Hindi stay free and offline-capable with Kokoro.
The subtitles use your phone's own Telugu font, so they show on phones and modern PCs.

## Limits
- **FLUX-schnell (the free picture model)** is good but not perfect. Faces and clothes stay similar across shots because the same description is reused, but they are not pixel-identical. Hands and any text inside pictures can be wrong. Regenerate bad shots with ↻.
- Very precise things, such as a real person's exact face or a specific logo, need a paid model or training a character model.
- **Motion** is camera movement over pictures, the same technique as most faceless story channels. Characters do not walk or talk inside a picture. True AI video (Wan, LTX, Kling, Veo) is the next tier.

## Upgrade path for a premium product
Selling videos at a high price is mostly about consistency and polish, so the roadmap, in order of value:

1. **Better picture model on the same pipeline.** Point the "OpenAI-compatible" picture setting at a stronger model (a paid FLUX or similar). Nothing else changes.
2. **Reference-image consistency.** Use a model that accepts a reference image (image edit or IP-Adapter). That locks a character's face across shots.
3. **Image-to-video.** Animate each picture for 4 to 5 seconds with open models such as Wan 2.x or LTX, or paid APIs. Open models need a 16 to 24 GB GPU. Free Colab and Kaggle GPUs are small and time-limited, so a rented GPU (a few dollars an hour) or a pay-per-clip API is the realistic route.
4. **Music, sound effects and templates.** Background music, ambience, intro and outro cards, and saved "series bibles" so a channel keeps the same cast.
5. **A small backend with accounts and payments** if you sell it as a service, so customers do not see your keys.

## Troubleshooting
- **"could not reach the server"**: wrong Worker address, or `ALLOWED_ORIGIN` does not match the site's address exactly.
- **"wrong password"**: the Worker password does not match `APP_TOKEN`.
- **"Workers AI binding named AI is missing"**: redo step 4 and use the name `AI`.
- **Plan step says the text AI failed**: it falls back to a simple plan. Edit the character text by hand, or check the Test connection.
- **Page won't load after an update**: upload all files together (`index.html`, `app.js`, `stage.js`, `studio.js`, `parallax.js`, `effects.js`, `depth-worker.js`, `style.css`, `tts-worker.js`).
