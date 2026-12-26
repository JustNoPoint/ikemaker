# Stable 1.0.0 and Nightly 691cddf

Written by IKEMaker on 2026-12-25 from the official source and documentation at commit `691cddf58f17` (nightly of 25 December 2026). The captured wiki pages in this library are older and describe the 1.0 behavior.

IKEMaker follows the engine target of your project. It never rewrites text or changes the target by itself.

| | Stable 1.0.0 | Nightlies before 691cddf | Nightly 691cddf |
|---|---|---|---|
| Commit | `81c6da71d689` | up to `f0e4b7f98c71` | `691cddf58f17` |
| Dialogue tokens | `<name=value>` | `<name=value>` | `<name:value>` |
| Dialogue text | one quoted text | string expression | string expression |
| Dialogue `speakerX` | no | no | yes |
| `DialogueVar`, Lua `dialogueVar` | no | no | yes |
| VictoryQuote | `value` | `value` | `value`, `text`, `team` |
| Tokens in a victory quote | none, shown as written | none, shown as written | wait, clear, cue, winname |

"No" in ZSS means the engine refuses the file. In CNS, unknown parameters are ignored and `DialogueVar` is refused.

## <a name="dialogue">Dialogue</a>

These rules are for Nightly 691cddf. For 1.0 tokens, see [Dialogue in the captured wiki](reference/wiki/State-controllers-%28new%29.html#new_dialogue).

- `textX`: one text, shown in number order. It is a string expression, so values can be joined in: `"Hello, " + (enemy,DisplayName)`. A plain number is refused.
- `speakerX`: PlayerID of a player who takes part, for example `enemy,ID`. A text that starts with `<speaker:X>` is said by that player. Other texts are said by the player who ran the controller.
- `hidebars`, `force` and `redirectid` work as before.

| Token | What it does |
|---|---|
| `<speaker:X>` | The player set with `speakerX` says this text. Only at the start, once. |
| `<side:X>` | Shows the text on side 1 or 2 instead of the speaker's team side. Only at the start, once. |
| `<pX.name:text>` | Changes the name on that side. |
| `<pX.face.spr:group,sprite>` | Face sprite, from that side's speaker. |
| `<pX.face.anim:anim>` | Face animation. -1 hides the face. |
| `<pX.face.active.spr:group,sprite>` | Face sprite while that side talks. |
| `<pX.face.active.anim:anim>` | Face animation while that side talks. |
| `<wait:ticks>` | Pauses the typing before the next letter. |
| `<clear>` | Clears the text typed so far. |
| `<cue:name>` | Shows nothing. `DialogueVar(cue)` returns the name for one frame. |

```zss
dialogue{
	speaker1: enemy,ID;
	text1: "<cue:voice1>First text.<wait:30>";
	text2: "<speaker:1>Second text.";
}
if DialogueVar(cue) = "voice1" {
	playSnd{value: 9100,0}
}
```

### Moving from 1.0 tokens

Nightly 691cddf drops 1.0 tokens from the text. Keep the old text for projects that target Stable.

| 1.0 | Nightly 691cddf |
|---|---|
| `<p2>` | `<side:2>`, or `<speaker:X>` and let the side follow the team |
| `<p1name=Name>` | `<p1.name:Name>` |
| `<p1name=enemy>` | `speakerX` and `<speaker:X>` |
| `<p1face=self,9100,0>` | `<p1.face.spr:9100,0>` |
| `<p1face=self,9100>` | `<p1.face.anim:9100>` |
| `<wait=60>` | `<wait:60>` |
| `<displayname=enemy>` | `"..." + (enemy,DisplayName) + "..."` |
| `<sound=...>`, `<anim=...>`, `<state=...>`, `<map=...>` | `<cue:name>`, and a controller that checks `DialogueVar(cue) = "name"` |

## <a name="dialoguevar">DialogueVar and Lua dialogueVar</a>

Nightly 691cddf only. Both read the text being typed by Dialogue, or by VictoryQuote on the victory screen. ZSS and CNS: `DialogueVar(cue)`, without quotes. Lua: `dialogueVar('cue')`.

| Argument | Result |
|---|---|
| `cue` | String. Name of the cue just reached, for one frame. Otherwise empty. |
| `line` | Number of the text shown, from 1. 0 when no text is shown. |
| `side` | 1 or 2. 0 on the victory screen or when no text is shown. |
| `playerid` | PlayerID of the speaker. -1 when no text is shown. |
| `skipped` | True for one frame after the player skipped the rest of a text. |

A cue is a signal, not a guarantee. Cues in a skipped part are not returned; use `skipped` to catch up. Tokens with no letter between them take effect together: a cue right after `<wait:60>` is returned before the pause, not after it. Several such cues are returned on separate frames, the last one first. Put a letter between them when order or timing matters.

## <a name="victoryquote">VictoryQuote</a>

- `value` picks a quote from `[Quotes]`, 0 to 99. Without a valid index the engine picks a random one. This works on every version.
- `text` (Nightly 691cddf) is the quote itself, as a string expression. It takes priority over `value`. A plain number such as `text: 5` is refused; write `"5"`.
- `team` (Nightly 691cddf): 1 also shows the quotes of winning teammates who ran VictoryQuote, 0 shows only the leader's. Without it the leader's setting applies, then the screenpack's `winquote.team.enabled`. The screenpack must show the teammate (`p1.num`).

Each call replaces the previous one, including `text` and `team`.

Nightly 691cddf tokens: `<wait:ticks>`, `<clear>`, `<cue:name>` and `<winname:text>`, which changes the winner name shown.

## <a name="quotes">[Quotes]</a>

The quotes are in the character's constants file, as `victory0` to `victory99`. Language sections such as `[ja.Quotes]` use the same keys.

```cns
[Quotes]
; Every version
victory1 = "You fought well."
; Nightly 691cddf
victory2 = "You fought well.<wait:30> But not well enough!<cue:laugh>"
```

- Nightly 691cddf reads the four VictoryQuote tokens here too. Stable 1.0.0 and older nightlies show them as part of the quote.
- 1.0 Dialogue tokens such as `<wait=30>` never worked here. Nightly 691cddf removes them from the quote, older builds show them.
- The text is used as written. Values cannot be joined in here; use VictoryQuote `text` for that.
- A semicolon ends the line, also inside the quotes.
- A cue is returned only when its quote is chosen and typed that far.

## <a name="screenpack">Screenpack keys</a>

Nightly 691cddf only. Older builds ignore these keys in `system.def`.

| Key | Values | Default |
|---|---|---|
| `menu.boxcursor.border.width`, `menu.boxbg.border.width`, `overlay.border.width` | left, top, right, bottom | 0, 0, 0, 0 |
| `....border.col` | red, green, blue | 255, 255, 255 |
| `....border.alpha` | source, destination | 255, 0 |
| `menu.boxcursor.border.pulse` | midpoint, amplitude, period | 0, 0, 0 |
| `menu.boxcursor.alpha` | source, destination | 255, 0 |
| `[Victory Screen]` `winquote.switchtime` | ticks before the next teammate's quote | 30 |
| `[Victory Screen]` `winquote.team.enabled` | 0 or 1 | 0 |
| `[Victory Screen]` `pX.active.spr`, `pX.active.anim`, `pX.face2.active.spr`, `pX.face2.active.anim` | portrait of the winner who is speaking | not set |

Prefixes such as `footer.overlay`, `textinput.overlay` and `movelist.overlay` take the same border keys. IKEMaker offers only the keys that the section reads.

## <a name="other">Other changes for 1.0 content</a>

From the official page "Updating to 1.1" at this commit. IKEMaker did not test these separately.

- HitDef: an `attr` without S, C or A never hits.
- HitOverride: a HitDef with `p1stateno` or `p2stateno` now connects against a matching HitOverride.
- ModifyBGM: `volume` uses the same scale as PlayBGM.
- ScreenBound: `stagebound` has no effect.
- Map: a map that was never set reads as int 0 instead of float 0.

## Sources (online)

- [State controllers (new)](https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/docs/pages/State-controllers-(new).md)
- [State controllers (changed)](https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/docs/pages/State-controllers-(changed).md)
- [Triggers (new)](https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/docs/pages/Triggers-(new).md)
- [Updating to 1.1](https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/docs/pages/Updating-to-1.1.md)
- [Screenpack defaults](https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/src/resources/defaultMotif.ini)
