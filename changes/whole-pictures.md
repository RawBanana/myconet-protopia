---
bump: patch
title: Photos appear once they are complete
public: Photos no longer fill in from top to bottom. Each one keeps its space in a plain colour and appears when it has fully loaded.
---
The cover photo (Join, Welcome, About), the photos in Amenities & tools, on the Map and in the About chapters now use
`core/components/WholePicture.tsx`: the box keeps its size and a plain colour, and the photo appears complete in one short
fade (none with reduced motion). Without JavaScript photos show as before. They also load smaller copies: the cover was
the full 1,988 px original on every phone. No migration, no new preloading of pages.
