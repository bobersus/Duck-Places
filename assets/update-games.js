// Keep the archive independent from the current Games catalogue. Configured IDs always win.
const DUCK_PLACES_UPDATE_GAMES = (() => {
  const fallback = [
    {"placeId": 135429961410565, "universeId": 8881377191, "name": "[🐶] Plants VS Pets!", "playing": 0, "visits": 367614},
    {"placeId": 129037710690382, "universeId": 8706724616, "name": "Don't Wake the Memes 😂", "playing": 0, "visits": 154373},
    {"placeId": 116000696149790, "universeId": 9111895546, "name": "Don't Steal the Pet 😺", "playing": 0, "visits": 126281},
    {"placeId": 131146262725992, "universeId": 8688305922, "name": "Don't Steal the Soccer Players ⚽", "playing": 0, "visits": 1351578},
    {"placeId": 74841063706561, "universeId": 9264442606, "name": "🎄 Don't Take the Christmas Brainrots! ❄️", "playing": 0, "visits": 98990},
    {"placeId": 117412602469270, "universeId": 9351526785, "name": "⚽ Find the Soccer Players!", "playing": 1, "visits": 806028},
    {"placeId": 140362899871634, "universeId": 9503575520, "name": "⚡ +1 Speed Brainrot Escape", "playing": 0, "visits": 24505},
    {"placeId": 79098716672556, "universeId": 9529342993, "name": "🌊 Escape Tsunami for 67 🧠", "playing": 0, "visits": 109000},
    {"placeId": 97026611450514, "universeId": 9621186953, "name": "⛏️ Break a Lucky Block for Soccer Players ⚽", "playing": 0, "visits": 356279},
    {"placeId": 112213813868621, "universeId": 9717663227, "name": "Survive Lava for Soccer Players ⚽", "playing": 0, "visits": 113716},
    {"placeId": 122816304079935, "universeId": 9773328974, "name": "Jump for Soccer Players! ⚽", "playing": 0, "visits": 2840430},
    {"placeId": 127812545015173, "universeId": 9789699160, "name": "Jump Escape for Lucky Blocks 🧠", "playing": 0, "visits": 77512},
    {"placeId": 118826252299916, "universeId": 9780466865, "name": "Jump Escape to Steal Soccer Legends ⚽", "playing": 3, "visits": 5932504},
    {"placeId": 98016706875864, "universeId": 9722653881, "name": "Survive LAVA for Forsaken!", "playing": 0, "visits": 467125},
    {"placeId": 91975522860736, "universeId": 9777772521, "name": "Jump for Forsaken!", "playing": 24, "visits": 1511440},
    {"placeId": 84987750820459, "universeId": 9935160060, "name": "Be a Lucky Block for Soccer Players ⚽", "playing": 2, "visits": 528921},
    {"placeId": 75713247211976, "universeId": 9937957650, "name": "Be a Lucky Block for Soccer Legends ⚽", "playing": 12, "visits": 8329594},
    {"placeId": 106757332745632, "universeId": 9938811150, "name": "Morph Tsunami to Steal Brainrots 🧠", "playing": 0, "visits": 765287},
    {"placeId": 116439383380073, "universeId": 10028413343, "name": "Steal from Soccer Legends ⚽", "playing": 43, "visits": 3975772},
    {"placeId": 107312375515501, "universeId": 10081815112, "name": "Kick a Soccer Legend ⚽", "playing": 2, "visits": 645348},
    {"placeId": 95890275830941, "universeId": 10084052057, "name": "Kick a Anime Fruits", "playing": 0, "visits": 1316496},
    {"placeId": 122041399584442, "universeId": 10091685088, "name": "Kick a Lucky Block for Brawl Stars", "playing": 1, "visits": 821215},
    {"placeId": 105083744529406, "universeId": 10087337562, "name": "Kick a Lucky Block for Forsaken", "playing": 0, "visits": 605932},
    {"placeId": 95130942377305, "universeId": 10141827032, "name": "Steal from Brawl Stars", "playing": 1, "visits": 1063091},
    {"placeId": 122363975940797, "universeId": 10162977158, "name": "Steal from Slimes", "playing": 0, "visits": 108432},
    {"placeId": 102824628124465, "universeId": 10250743032, "name": "Lucky Block Gate Runner", "playing": 0, "visits": 325771},
    {"placeId": 108385878633583, "universeId": 10266169876, "name": "Soccer Legends Game ⚽", "playing": 10, "visits": 5162337},
    {"placeId": 102440227128223, "universeId": 10270435186, "name": "Devil Fruits Game", "playing": 0, "visits": 34553},
    {"placeId": 72457210303073, "universeId": 10306657017, "name": "+1 Jump Keyboard Brainrot Escape 🧠", "playing": 0, "visits": 31088},
    {"placeId": 83473049785066, "universeId": 10426292120, "name": "Build a Squishy Dumpling Defense!", "playing": 0, "visits": 124440},
    {"placeId": 109096888950069, "universeId": 10414835165, "name": "Lucky Brawlers", "playing": 2, "visits": 506659},
    {"placeId": 74504855935266, "universeId": 10770344698, "name": "Roll and Catch Eggs ", "playing": 0, "visits": 17378},
    {"placeId": 83765689176609, "universeId": 10772429165, "name": "Sling to Steal an Egg", "playing": 0, "visits": 22521},
    {"placeId": 121442124926742, "universeId": 10768463047, "name": "Lucky Animals 🐲", "playing": 0, "visits": 80592},
    {"placeId": 90809762786603, "universeId": 10782142447, "name": "Lucky Block Miners Battle", "playing": 34, "visits": 17957}
  ];
  const current = new Set(DUCK_PLACES_GAMES.map(game => game.universeId));
  return DUCK_PLACES_GAMES.concat(fallback.filter(game => !current.has(game.universeId)));
})();
