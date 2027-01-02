# Try the Minterator in your Steam Frame

Your own music as a light show all round you, drawn on your PC and sent to the headset. The show follows your eyes.

**FLASHING LIGHTS. This show has strong flashes, strobing and fast patterns, filling your whole view. Don't use it if you, or
anyone who might put the headset on, has photosensitive epilepsy or has ever had a seizure from flashing lights.** Sit down
for your first go, and take the headset off at the first sign of feeling ill.

This is an early test version, made on one PC, so you may be the second person ever to try it. If 0.2 gives you trouble, the
version before it, 0.1, is still on the download page.

## What you need

- A Steam Frame.
- A Windows PC (64-bit Intel or AMD processor) that already runs SteamVR games in the headset.
- A good graphics card. The one it is known to work on is an Nvidia RTX 4070 Laptop, at close to 90 frames a second for
  most of the time (the train, below, is slower). Other Nvidia cards should be fine. AMD and Intel graphics have not been tried.
- SteamVR on the PC (free, in the Steam store). Version 2.19.7 is the one it was tried with.

## 1. Get it

1. Download `Minterator-VR-….zip` from https://github.com/FrunkQ/gondryator/releases (under "Assets").
2. Right-click it, choose **Extract All**, and put it somewhere ordinary, such as your Desktop. It can't run from inside the
   zip, and it needs to be allowed to write in its own folder, so not in Program Files.

There is nothing to install.

## 2. Connect the headset

1. The first time only: plug the Frame's wireless adapter into the PC, start SteamVR, accept the driver, choose to pair, and
   type the code in the headset.
2. In the headset, open the Steam menu and click your PC's name. SteamVR starts on the PC and you see its room around you.

## 3. Turn on eye tracking

Both of these are off until you turn them on, and they only show up **while the headset is connected**.

1. Open SteamVR's settings: the small SteamVR window on the PC, its menu, **Settings**. (Or **VR Settings** in the headset.)
2. Open the **Steam Link** page.
3. Turn on **Share eye tracking data to other apps on this PC**. This is the one that matters.
4. Optional, so that a slow blink can choose a song: at the bottom left, set **Advanced Settings** to **Show**. Back on the
   Steam Link page, turn on **Enable OSC** and leave its port at 9000. (VRChat uses the same port, so not both at once.)

If you would rather not, skip this step: the show follows your head instead. Your eye movements are used while it runs, to
steer the show. They aren't sent anywhere. A few recent readings of where you looked go in `last-run.log`, in the app's own
folder, to help find faults. Both settings let other programs on your PC see your eyes too, so turn them off afterwards if
you like.

## 4. Start it

1. Double-click **Minterator-VR.cmd** on the PC. Windows may say it doesn't know the publisher, because the app isn't signed:
   **More info**, then **Run anyway**, if you are happy with where you got it.
2. A black window opens on the PC. Leave it open: it is the app, and it says what is going on.
3. Put the headset on. **Close any menu that is in front of you**, such as the SteamVR dashboard. The show waits until you do.
4. Covers hang in front of you. Look at one until the circle closes on it (about two seconds), and the song starts. Loading
   takes a few seconds, and the first ten seconds may be jerky.

**Which songs?** Put them in your Music or Downloads folder (MP3, FLAC, M4A, OGG or OPUS) and start the app again. It offers
the newest few, and a made-up demo song if there aren't many. To play one in particular, drop its file onto `Minterator-VR.cmd`. Songs from Spotify and the like
won't work, because it needs the file. Your music stays on your PC.

## The train (experimental)

Two plates hang above the songs: **Minterator** and **The train**. Look at the train's for a second, or press T in the black
window, then choose a song. You sit in a little railway carriage, and the scenery passes in time with the music. Turn round for
the other window.

It isn't finished. It runs at about 65 frames a second where the headset wants 90, so it may judder, and unlike the Minterator
it does move you along. Stop if it makes you feel queasy. It remembers your choice, so look at the Minterator's plate to go back.

## While it plays

| Do | On the controller | Key in the black window |
|---|---|---|
| Turn the show to face you | Right B | F |
| Choose another song | Left Y | S |
| Eyes on or off | Left X | E |
| Hold one place, or let the song choose again | | G |
| How much goes on (fewer things runs faster) | | D |
| Rain now (find the sun for a rainbow) | | R |
| Crack the sky now | | K |
| Fireflies now | | L |
| On to the comfort tests, and round to the show again | Right A | N |
| The Minterator or the train, while choosing a song | | T |
| Leave | | Q |

G, D, R, K, L and N are for the Minterator.

Now and then it tries following your eyes a little faster or slower, and asks which you liked. Look at your answer.

## If something is wrong

| What you see | What to do |
|---|---|
| "No headset is connected" | Connect it first (step 2), so you can see SteamVR's room, then start the app again. |
| "No headset software found" | In SteamVR's settings, **OpenXR** page, choose **Set SteamVR as OpenXR Runtime**. |
| "Close the menu to begin" | The headset's own menu is in front. Close it, or press P in the black window. |
| "Eye tracking: not offered" in the black window | Step 3. Check the setting, then restart SteamVR and the app. |
| It looks the wrong way | Look where you want the front to be and press F, or B on the right controller. |
| It stutters | In the Minterator, press D until it is smooth. Close other things that use the graphics card. |
| It asks for the Visual C++ runtime | Get it from Microsoft: https://aka.ms/vs/17/release/vc_redist.x64.exe |
| Anything else | Tell whoever sent you here, or the Discord (https://discord.gg/xhHcDVfDwQ), and say which graphics card you have. `last-run.log`, next to the app, says what happened. It includes song titles and where you looked, so read it before you post it. |

To remove it, delete the folder.

The source is at https://github.com/FrunkQ/gondryator, in the `vr` folder of the `minterator-vr` branch. The Minterator is
public domain; the libraries it is built on keep their own licences, in the `licenses` folder of the download.
