import type { Phrases } from '../phrases';

export const townPhrases: Phrases = {
  // town-construction: ground and placement reasons
  'Unexplored land': '미탐험 지역',
  'Another world': '다른 세계',
  Water: '물',
  Mountains: '산',
  Ice: '얼음',
  Lava: '용암',
  'Rocky ground': '암석 지대',
  'A dungeon entrance': '던전 입구',
  'Grows from an earlier stage': '이전 단계에서 성장합니다',
  'Needs {0} people in this village': '이 마을에 정착민 {0}명이 필요합니다',
  'Found the camp first': '먼저 캠프를 세우세요',
  'Camps must stand far apart': '캠프는 서로 멀리 떨어져야 합니다',
  'Torches need a completed road': '횃불은 완성된 길에만 세울 수 있습니다',
  Occupied: '이미 사용 중',
  'On the road': '길 위',
  'Fields in the way': '밭이 가로막고 있습니다',
  'Needs forest close by': '가까이에 숲이 필요합니다',
  'Needs rocky ground close by': '가까이에 암석 지대가 필요합니다',

  // town-construction: roads
  'Hold and draw a road': '누른 채로 길을 그리세요',
  'Too short': '너무 짧습니다',
  'Too long': '너무 깁니다',
  'Cannot bridge the sea': '바다에는 다리를 놓을 수 없습니다',
  'A bridge needs dry banks': '다리 양 끝은 마른 땅이어야 합니다',
  'Bridge too long': '다리가 너무 깁니다',
  'Building in the way': '건물이 가로막고 있습니다',
  'Must connect to the settlement': '정착지와 이어져야 합니다',
  'Must connect to a camp or its roads': '캠프 또는 캠프의 길과 이어져야 합니다',
  'This road belongs to a neutral settlement': '중립 정착지의 길입니다',
  'Road already exists': '이미 길이 있습니다',
  'No road there': '그곳에는 길이 없습니다',
  'Already paved': '이미 포장되었습니다',
  'Lay the road first': '먼저 길을 놓으세요',
  'Road work needs a resident with a shovel.': '길을 놓으려면 삽을 가진 주민이 필요합니다.',
  'No such road': '없는 길입니다',

  // town-construction: fields and demolition
  'Too many corners in the pasture': '우리의 모서리가 너무 많습니다',
  'Pasture in the way': '동물 우리가 가로막고 있습니다',
  'Not arable': '경작할 수 없는 땅',
  'Road in the way': '길이 가로막고 있습니다',
  'This building belongs to a neutral settlement': '중립 정착지의 건물입니다',
  'The seat of the settlement stays': '정착지의 본거지는 철거할 수 없습니다',
  'This field belongs to a neutral settlement': '중립 정착지의 밭입니다',
  'Nothing to clear': '철거할 것이 없습니다',
  'Someone is working at this station': '누군가 이 작업대에서 일하고 있습니다',
  // clear-order-hud: the Clear button in an inspector
  'Clear it': '철거',
  'Press again to clear': '한 번 더 누르면 철거',
  'Residents will tear it down.': '정착민들이 가서 허뭅니다.',
  'Keep it': '그대로 두기',
  'Marked for clearing: {0}% torn down': '철거 표시됨: {0}% 허묾',
  'Tearing it down: {0}': '허무는 중: {0}',
  'Waiting for free residents': '한가한 정착민을 기다리는 중',

  // town-construction: notices
  'The chapel now follows the {0}': '예배당이 이제 따르는 신앙: {0}',
  '{0} moves from the {1} to the {2}': '{0}: {1}에서 {2} 쪽으로 일터를 옮깁니다',
  'Discovered {0}, home to neutral coastal giants': '{0} 발견: 중립 해안 거인들의 거처',
  'Discovered {0}, a way to {1}': '{0} 발견: {1} 방면으로 가는 길',
  '{0} (x{1})': '{0} (x{1})',

  // town-devotion
  'Complete an altar first.': '먼저 제단을 완성하세요.',
  'This altar belongs to another settlement.': '다른 정착지의 제단입니다.',
  'Complete a camp for this altar.': '이 제단이 속한 캠프를 완성하세요.',
  'Waiting for a home.': '빈집을 기다리는 중입니다.',

  // town-models: seasons
  Spring: '봄',
  Summer: '여름',
  Autumn: '가을',
  Winter: '겨울',

  // town-economy
  'Camp #{0} needs food for winter': '캠프 #{0}에 겨울 식량이 부족합니다',
  'Harvest: +{0} food': '수확: 식량 +{0}',
  'Spring begins': '봄이 시작됩니다',
  'Spring of year {0} begins': '{0}년째 봄이 시작됩니다',
  'Summer begins': '여름이 시작됩니다',
  'Autumn begins': '가을이 시작됩니다',
  'Winter begins': '겨울이 시작됩니다',
  'The stores are full': '저장고가 가득 찼습니다',
  'Needs food in store': '비축된 식량이 필요합니다',
  'Needs a market close by': '가까이에 시장이 필요합니다',
  'Needs {0} workers': '일꾼 {0}명이 필요합니다',
  'Needs {0} people': '정착민 {0}명이 필요합니다',
  'In a town of {0}, merges with 3 mature townhouses huddled beside it':
    '정착민 {0}명인 마을에서, 곁에 모인 다 자란 연립주택 3채와 합쳐집니다',
  'Needs {0} gold from guests ({1} so far)': '손님 수입 {0} 골드 필요 (현재 {1})',
  'Needs {0} residents trained ({1} so far)': '훈련을 마친 정착민 {0}명이 필요합니다 (현재 {1}명)',
  'Needs clear ground around it to grow': '성장하려면 주변에 빈 땅이 필요합니다',
  'Waiting for {0}': '{0} 대기 중',
  '{0} grew into a {1}': '{0}: {1} 단계로 성장했습니다',
  'Four townhouses merged into a manor': '연립주택 4채가 저택으로 합쳐졌습니다',

  // town-encounters
  'A giant is slain (+{0} gold)': '거인을 처치했습니다 (+{0} 골드)',
  'A monster is slain (+{0} gold)': '몬스터를 처치했습니다 (+{0} 골드)',

  // town-equipment
  'A completed home camp is required': '완성된 소속 캠프가 필요합니다',
  'Not enough settlement materials': '정착지의 재료가 부족합니다',
  '{0} crafted {1}': '{0}: {1} 제작 완료',
  '{0} stopped making the {1}': '{0}: {1} 만들기를 그만두었습니다',
  '{0} in hand': '{0}을(를) 손에 들었습니다',
  'Build a workbench first': '먼저 작업대를 지으세요',

  // town-hiring
  "Welcome new settlers at the altar.": "제단에서 새 정착민을 맞이하세요.",
  'Complete a guild first.': '먼저 길드를 완성하세요.',
  'This guild belongs to another settlement.': '다른 정착지의 길드입니다.',

  // town-monsters
  'A horde pours out of {0}!': '{0}에서 몬스터 무리가 쏟아져 나옵니다!',
  'Raiders close in from {0} and {1}!': '습격대가 두 곳에서 조여 옵니다: {0}, {1}!',
  'Monsters from {0} raid the settlement!': '{0}에서 나온 몬스터들이 정착지를 습격합니다!',
  '{0} was killed by a provoked giant': '{0}: 성난 거인에게 죽었습니다',
  '{0} was killed by monsters': '{0}: 몬스터에게 죽었습니다',
  '{0} was killed': '{0}: 죽었습니다',
  '{0} reached level {1}!': '{0}: 레벨 {1} 달성!',
  'A guest was killed': '손님이 죽었습니다',
  'Monsters tore up a paved road': '몬스터가 포장된 길을 파헤쳤습니다',
  'Monsters tore up a road': '몬스터가 길을 파헤쳤습니다',
  'Monsters wrecked the {0} site': '몬스터가 건설 현장을 부쉈습니다: {0}',
  'Monsters destroyed the {0}': '몬스터가 건물을 파괴했습니다: {0}',

  // town-people
  '{0} moves on': '{0}: 다음 여정을 떠납니다',

  // town-realm: expedition reasons
  'No known dungeon there': '그곳에 알려진 던전이 없습니다',
  'A neutral giant dwelling': '중립 거인의 거처',
  'This map has no open sea for the world beyond': '이 지도에는 너머의 세계가 자리할 넓은 바다가 없습니다',
  'No party is beyond a gate': '관문 너머에 파티가 없습니다',
  'The party is fighting': '파티가 전투 중입니다',

  // town-realm: notices
  'The way home': '귀환로',
  'The party steps through {0} into {1} (floor {2} of {3})':
    '파티가 {0} 너머로 건너갑니다: {1} ({3}층 중 {2}층)',

  // town-realm: reward panel
  'Floor {0} cleared': '{0}층 정리 완료',

  // town-tick
  '{0} is repaired': '{0} 수리 완료',
  '{0} is finished': '{0} 건설 완료',
  'A road is mended': '길을 보수했습니다',
  'A road is paved with stone': '길을 돌로 포장했습니다',
  'A road is laid': '길을 놓았습니다',

  // town-wildlife
  '{0} hunted (carrying {1} food)': '{0} 사냥 성공 (식량 {1} 운반 중)',
  '{0} hunted (+{1} food)': '{0} 사냥 성공 (식량 +{1})',
  '{0} fell while hunting': '{0}: 사냥 중에 쓰러졌습니다',
  // Station levels and upgrades
  "{0} raised the {1} to level {2}": "{0}: {1}을(를) {2}단계로 올렸습니다",
  "{0} level {1}": "{0} {1}단계",
  "workbench": "작업대",
  "smithy": "대장간",
  "Needs a level {0} {1}": "{0}단계 {1} 필요",
  "Build a smithy first": "먼저 대장간을 지으세요",
  "Needs level {0}": "레벨 {0} 필요",
  "Blocks a door": "문을 막습니다",
};
