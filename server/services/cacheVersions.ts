let wardrobeVersion = 1;
let settingsVersion = 1;
let outfitSelectionVersion = 1;

export function bumpWardrobeVersion(): number {
  wardrobeVersion += 1;
  return wardrobeVersion;
}

export function bumpSettingsVersion(): number {
  settingsVersion += 1;
  return settingsVersion;
}

export function bumpOutfitSelectionVersion(): number {
  outfitSelectionVersion += 1;
  return outfitSelectionVersion;
}

export function getCacheVersions(): {
  wardrobeVersion: number;
  settingsVersion: number;
  outfitSelectionVersion: number;
} {
  return {
    wardrobeVersion,
    settingsVersion,
    outfitSelectionVersion,
  };
}
