// 确定性伪随机（mulberry32）：种子固定时数据逐字节一致，
// 判分账里「同毫秒事件」「租户分布」才可跨机复现。
export function mkRandom(seed) {
  let a = seed | 0;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (n) => Math.floor(next() * n) % (n || 1) };
}
