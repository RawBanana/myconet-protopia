---
bump: patch
title: A long pop-up keeps its close button in sight
public: When you scroll down in a long pop-up, its title and close button stay at the top.
---
The head of `ModalShell` sticks to the top while the pop-up scrolls (`globals.css`). Seen on the traffic lights' long lists, and
it holds for every pop-up that uses `ModalShell`. No database change.
