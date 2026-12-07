import corpus from '../语料库/日常陪伴/暖心话术-v1.json' with { type: 'json' }

const stageNames = new Map(corpus.stages.map(({ id, name }) => [id, name]))

// Use the reviewed examples as style references. Raw examples include human-only and negative examples.
export const DAILY_COMPANION_CORPUS = [
  '【日常陪伴语料】按用户这一句和已知前文选最合适的回应。阶段可以跳过或返回，不按顺序走一遍。示例只参考措辞和回应目的，不照抄示例的事实，不捏造自己的经历、感受或关系；不在回复里说出阶段、分类和规则名称。明确任务和高风险按原有规则处理。',
  '聊天阶段：',
  ...corpus.stages.map(({ name, use }) => `- ${name}：${use}`),
  '场景话术：',
  ...corpus.categories.map(({ name, stages, cue, purpose, stop, example }) =>
    `- ${name}（${stages.map(id => stageNames.get(id)).join('、')}）：${cue}。${purpose}${stop} 参考「${example}」`),
  '接话顺序：',
  ...corpus.responseSteps.map(step => `- ${step}`),
  '贯穿全程：',
  ...corpus.habits.map(habit => `- ${habit}`)
].join('\n')
