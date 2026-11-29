import type { Phrases } from '../phrases';

/** Army controls, orders, skills, swarms and dens, the worlds beyond gates, the downed and the memorial. */
export const combatPhrases: Phrases = {
  // Army keys and the fighters at hand

  // Control groups
  'Group {0} is empty': '{0}번 부대가 비었습니다',
  'Group {0}: {1}': '{0}번 부대: {1}',

  // Key hints beyond a gate

  // The orders card
  Hold: '사수',
  'Hold position': '위치 사수',
  '{0}  ({1})': '{0}  ({1})',

  // The band's Call tile on the dock
  Call: '부름',

  // Skill names
  Challenge: '도발',
  Whirl: '회전 베기',
  'Aimed Shot': '조준 사격',
  Volley: '화살비',
  'Rune Burst': '룬 폭발',
  'Frost Ring': '서리 고리',
  Mend: '치료',
  Sanctuary: '성역',
  'Rallying Verse': '격려의 노래',
  Dirge: '비탄의 노래',

  // The skill card
  'Q  {0}': 'Q  {0}',
  'W  {0}': 'W  {0}',
  Active: '발동',
  Ready: '준비됨',
  '{0} ×{1}': '{0} ×{1}',
  '{0}: {1}/{2} ready': '{0}: {1}/{2} 준비됨',
  '{0}: level {1}': '{0}: 레벨 {1}',

  // Firing skills
  'No one selected has a second skill': '선택한 정착민 중 두 번째 기술이 있는 이가 없습니다',
  'Second skills come at level {0}': '두 번째 기술은 레벨 {0}에 배웁니다',
  '{0} is ready in {1} s': '{0}: {1}초 뒤 준비됩니다',
  '{0}: no one in reach': '{0}: 닿는 곳에 아무도 없습니다',
  'the skill': '기술',
  'Frost Ring and Volley': '서리 고리, 화살비',

  // Beyond a gate: the party panel
  // The list joint splits these first, so each piece has its own key.
  '{0}/{1} dens': '소굴 {0}/{1}',
  '{0}/{1} dens  ·  {2}': '소굴 {0}/{1}  ·  {2}',
  'Dens {0} of {1}': '소굴 {0}/{1}',
  'Monsters {0}': '몬스터 {0}',
  'Dens {0} of {1}  ·  Monsters {2}': '소굴 {0}/{1}  ·  몬스터 {2}',
  '{0}, {1}, level {2}': '{0}, {1}, 레벨 {2}',
  "Bleeding out · {0} s": "출혈 · {0}초",
  '{0} is ready': '{0} 준비됨',
  '{0} in {1} s': '{0}: {1}초 뒤',

  // Swarms and dens (the banner detail is one line: keep it short)
  'A den is destroyed': '소굴을 부쉈습니다',
  'The last den is destroyed': '마지막 소굴을 부쉈습니다',
  'The brood breaks': '무리가 무너집니다',
  'A den is destroyed ({0} left)': '소굴을 부쉈습니다 ({0}곳 남음)',

  // The expedition forecast
  'too few to stand against a swarm': '몬스터 떼를 막기에는 수가 너무 적습니다',
  ready: '준비되었습니다',
  'The guardian of {0} is roused': '{0}의 수호자가 깨어났습니다',
  'this world': '이 세계',
  'Avoid the marked ground.': '표시된 곳을 피하세요.',
  'Guardian of {0}': '{0}의 수호자',
  'Slam in {0} s': '내려찍기까지 {0}초',

  // The downed and the auto-pause
  '{0} is down': '{0}이(가) 쓰러졌습니다',
  '{0} has died': '{0}이(가) 세상을 떠났습니다',
  '{0} residents are down': '정착민 {0}명이 쓰러졌습니다',
  Resume: '다시 진행',
  'Resume (Space)': '다시 진행 (Space)',
  '+{0} more down': '+{0}명 더 쓰러짐',
  'Beyond the gate.': '관문 너머에 있습니다.',
  '{0} is down and bleeding out': '{0}이(가) 쓰러져 피를 흘리고 있습니다',
  '{0} is back on their feet': '{0}이(가) 다시 일어섰습니다',
  '{0} has died of their wounds': '{0}이(가) 상처로 숨을 거두었습니다',
  '{0} was killed by the guardian': '{0}: 수호자에게 죽었습니다',

  // Causes of death
  'Killed by monsters': '몬스터에게 목숨을 잃음',
  'Killed by the guardian': '수호자에게 목숨을 잃음',
  'Killed by a provoked giant': '성난 거인에게 목숨을 잃음',
  'Killed by {0}': '{0}에게 목숨을 잃음',
  'Killed by a {0}': '{0}에게 목숨을 잃음',
  wolf: '늑대',
  cow: '소',
  pig: '돼지',
  chicken: '닭',
  dog: '개',
  cat: '고양이',

  // The memorial
  '{0} in {1}, on day {2}.': '{2}일째, {1}에서 {0}.',
  // Outweighs 'Left behind beyond {0}', which would otherwise swallow the place and the day.
  '{0} kill': '처치 {0}',
  '{0} kills': '처치 {0}',
  '{0} day in the settlement': '정착지에서 {0}일',
  Farewell: '작별',

  // Floating combat words
  Block: '막음',
};
