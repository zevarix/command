# Hold D4

[Play in your browser](https://zevarix.github.io/command/). Open **Game menu → Practice → Hold D4**. Try a reaction, check the scout’s remaining HP, then choose **Retry** and try the other choice. **Compare outcomes** shows where the two recorded games diverged and what each side earned. **Exit** resumes your match without replacing the save.

## Play beyond the exercise

To control what happens after the shot, use **Take Command** in the full replay. Opening a recording replaces the active autosave, so first keep a copy in **Game menu → Save shelf**.

This exercise uses the two completed local games from the independent browser check. Each file contains a full simulated position with both hands. Neither file has a human participant or any real model data.

1. Download [the example recording](https://github.com/zevarix/command/releases/download/v0.1.0-preview.4/Relay-Station-07.json) or use `tests/fixtures/relay-07.json` in the checkout. Open the game menu, select **Open recording** and choose the JSON file.
2. Jump forward two rounds, then step forward three decisions. The timeline should show **15 / 42**. The Heavy Brute at D6 is attacking the Recon Specialist on D4. The specialist has 3 HP. Seat B is active. Seat A has the decision.
3. Decide what the center will be worth. Cover costs 1 CP now. Losing the piece gives up the center's point and the next-round CP bonus unless you can retake it.
4. Select **Take Command**. Choose **Control both seats** for the local exercise, or play Seat A against the computer to try a different follow-up. Use Cover Protocol or Decline. The same attack should resolve once. Select the game menu and return to the original to try the other choice.

With Cover, Recon survives on 2 HP and is slowed. Declining removes it. In the two recorded lines the follow-up maneuvers are deliberately matched. Holding D4 led to an 8–3 Response win, and losing it led to a 4–4 draw. Human opponents may contest the center or pressure another site instead. The published scores here describe these two lines only. A live branch is free to develop differently.

The second file, `tests/fixtures/relay-07-decline.json`, is the complete alternative. A regression test restores both recorded games, checks their common decision boundary, then reconstructs the alternate game from the original and compares its identifier.
