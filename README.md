<p align="center">
  <img src="renderer/assets/logo.png" alt="Pokemon Showdown Evolved logo" width="160">
</p>

# Pokemon Showdown Evolved

Pokemon Showdown Evolved is a free, open-source desktop app for [Pokémon Showdown](https://play.pokemonshowdown.com/). It includes a modernized look with a convenient system and additional features, like playable bots, replay notes, and team building tools.

[Download the latest published release](https://github.com/influxtion/Pokemon-Showdown-Evolved/releases/latest). Choose only the platforms listed in that release's assets. No Git or Node.js is needed to install the desktop app.

Version **1.0.0** is being prepared and has not been published yet. The planned direct-download Mac build uses Developer ID signing and notarization and requires macOS 13 or later. Native verification is still required before advertising Mac support. Local Foul Play may require Apple's Command Line Tools; local Metamon requires Apple Silicon and macOS 14 or later and is unavailable on Intel Macs. Cloud bots support both Mac architectures when the service is available. [Mac release preparation](docs/mac-release.md).

## Home preview

[![Pokemon Showdown Evolved classic Home in light mode, with Daily Bot Gauntlet Challenge, battle setup, news, and chat rooms](assets/readme/home-light.png)](assets/readme/home-light.png)

The classic Home layout in light mode, with the Evolved sidebar, Sunrise Ocean background, and Daily Bot Gauntlet Challenge. Captured from the running app in an isolated guest profile on November 20, 2026. Click the image to view it at full resolution. [See a Foul Play battle with Showdex](assets/readme/battle.png).

## Features

- **Online play:** The official Showdown client modernized with a clean, restyled look and collected all together
- **Bot practice:** Practice against the best bots in competitive Pokemon with just a click, like how Chess and other competitive games do it. Test teams and your skill
- **Showdex:** Optional damage calculations integrated. Install it on first launch or from Settings
- **Pokémon filters:** Narrow the Teambuilder's list by type, matchup, moves, role, ability, stats, tier and more, and sort by any stat, bulk or weight
- **Team lab:** Analyze any team: type chart and coverage, roles, speed tiers, Smogon damage calcs, and 1-on-1 matchups against the format's common sets, with teammate ideas
- **Daily Bot Gauntlet Challenge:** three attempts each day against Medium difficulty, with local streaks and clear history. Keep sharp and work towards winning
- **Replay notes:** Bookmark replay links, write notes, watch replays alongside them, and import or export backups with conflict review.
- **Your workspace:** Light and dark themes, two Home layouts, adjustable battle width, and keyboard shortcuts for tabs and notes.

Online play requires an internet connection. Bot practice is separate from your Showdown account and the public ladder; the app never searches, challenges, or chooses moves on your online account automatically.

Choose a Home layout on first launch, then install Showdex or skip it. Sign in through Showdown for online play, or open **Bots** for practice. Foul Play runs in the cloud by default; its local download is optional.

Read [Privacy and data use](PRIVACY.md) for local storage, embedded advertising, cloud bot traffic and deletion controls. The same summary is available in Settings.

## Mascot and credits

<img src="assets/readme/eevee.png" alt="Pixel-art Eevee, our mascot" width="96" height="96">

Eevee is our mascot. The pixel sprite comes from [Pokémon Showdown](https://play.pokemonshowdown.com/sprites/gen5/eevee.png).

Built with [Electron](https://www.electronjs.org/), [Pokémon Showdown](https://github.com/smogon/pokemon-showdown), [Showdex](https://github.com/doshidak/showdex), and [Foul Play](https://github.com/pmariglia/foul-play).

This is an independent fan project, not affiliated with Pokémon Showdown, Smogon, Nintendo, Game Freak, or The Pokémon Company.

## License

The app is licensed under [AGPL-3.0-or-later](LICENSE). Third-party components retain their own licenses: the practice client and Showdex use AGPL-3.0, the simulator uses MIT, and Foul Play uses GPL-3.0. Bundled components include their license and required source materials. Showdex is included as an optional install payload; Foul Play is downloaded only when requested.

Pokémon names and artwork belong to their respective owners and are not covered by the app's software license.
