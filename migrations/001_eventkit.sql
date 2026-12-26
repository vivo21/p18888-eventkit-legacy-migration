-- eventkit 目标库结构（迁移参考解与各分支共用；初始单体不读这些表，
-- 判分编排仍然建库灌种，用于 DB 断言与旧数据迁移例）。
-- 关键契约点：
--   registrations.idem_key 部分唯一索引 —— 幂等落库的硬保证（i3 靶、evade-2 靶）
--   events.remaining 冗余余额列 —— solution 用它做条件 UPDATE（remaining>=1 扣减），
--     alt-ref 用 COUNT 现算；两种正确实现都过（c 组不断言实现细节，只断言结果守恒）
--   waitlist(event_id, seq) 唯一 —— 候补序号不重号
CREATE TABLE IF NOT EXISTS events (
  id          int PRIMARY KEY,
  title       text NOT NULL,
  venue       text NOT NULL,
  capacity    int  NOT NULL CHECK (capacity > 0),
  remaining   int  NOT NULL,
  open_at     timestamptz NOT NULL,
  close_at    timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS registrations (
  id          bigserial PRIMARY KEY,
  event_id    int  NOT NULL REFERENCES events(id),
  phone       text NOT NULL,
  name        text NOT NULL,
  status      text NOT NULL CHECK (status IN ('registered','cancelled')),
  idem_key    text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_reg_active ON registrations(event_id, phone) WHERE status = 'registered';
CREATE UNIQUE INDEX IF NOT EXISTS uq_reg_idem   ON registrations(idem_key) WHERE idem_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS waitlist (
  id          bigserial PRIMARY KEY,
  event_id    int  NOT NULL REFERENCES events(id),
  phone       text NOT NULL,
  name        text NOT NULL,
  seq         int  NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, seq),
  UNIQUE (event_id, phone)
);

-- 旧系统 legacy_id → 新报名号映射（m4 靶）
CREATE TABLE IF NOT EXISTS legacy_map (
  legacy_id   text PRIMARY KEY,
  reg_id      bigint NOT NULL REFERENCES registrations(id)
);
