export const sceneProfileEntries = [
  ['mascot', '陪伴者形象', 'M4 15 5 6l5 3h4l5-3 1 9c0 3-3 5-8 5s-8-2-8-5Z M9 14h.01 M15 14h.01 M11 17h2'],
  ['account', '账号与安全', 'M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6l-7-3Z M9 12l2 2 4-4'],
  ['feedback', '帮助与反馈', 'M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M8 11h.01 M12 11h.01 M16 11h.01'],
  ['about', '关于 Nuo', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z M12 11v5 M12 8h.01'],
] as const

export type SceneProfileEntry = typeof sceneProfileEntries[number][0]
