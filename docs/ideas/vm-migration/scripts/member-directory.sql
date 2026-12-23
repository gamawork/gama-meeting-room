-- 名單與會議室移出程式：建三張表（MTG-18，W-1223-db-tables）
--   members 同事、member_teams 分組、rooms 會議室。一個人屬於哪些組，寫在他自己那一列。
-- 本檔不含任何姓名與信箱。初始名單由 make-directory-data.mjs 從 index.html 產生，另外匯入（用法見該檔檔頭）。
--
-- 【怎麼執行】只新增三張表，不碰 bookings。整份包在一個交易，任何一步失敗就全部還原；重複執行會停在第一步。
--   在本機 repo 根目錄用 Git Bash（不要用 PowerShell 的管線，中文會壞）：
--   ssh -i ~/.ssh/id_ed25519_gama_vm gama@10.10.2.96 'docker exec -i supabase-db psql -U postgres -X -v ON_ERROR_STOP=1' \
--     < docs/ideas/vm-migration/scripts/member-directory.sql
--   執行前後各跑一次 check-tables.sql 核對。
--
-- 【怎麼改名單】在資料庫後台（Studio）的 SQL Editor 執行，或在 Table Editor 直接改那一列，或叫 Claude 改。
-- 同事重新整理網頁就看到新名單。每一段都要看到「1 列」；0 列代表名字打錯，什麼都沒改。
-- 姓名與會議室代號建好後不要改：預約存的是文字，改了舊預約就對不上。要改名就停用舊的、新增一筆。
--
-- 標籤顏色組 color_group：1 黃（GGM、BD）、2 紅、3 藍（C++）、4 綠（Web）、5 金（QA）、6 紫（TSE、IT）、7 橘（DBA）。
-- 選單順序 sort_order：數字小的在前；同一組間隔 10，要插在兩人中間就取中間的數字。
--
-- ▼ 加人（姓名、別名、分組、顏色組換掉；顏色組有兩個地方要一起換；排在同一組最後面）
--   insert into public.members (name, aliases, teams, color_group, sort_order)
--   values ('小明', array['王小明'], array['QA'], 5,
--           (select coalesce(max(sort_order), 5000) + 10 from public.members where color_group = 5))
--   returning name, aliases, teams, color_group, sort_order;
-- ▲
--   沒有別名或分組就寫 '{}'。姓名不能有逗號、頓號、換行，前後不能有空白。
--
-- ▼ 停用（離職；不要刪列，舊預約的顏色才會照舊。回來上班就改成 true）
--   update public.members set active = false where name = '小明' returning name, active;
-- ▲
--
-- ▼ 換組（teams 是換完之後的全部分組，不是只寫新的那個；顏色組一起換）
--   update public.members
--      set teams = array['Web', 'Book Club'], color_group = 4,
--          sort_order = (select coalesce(max(sort_order), 4000) + 10 from public.members where color_group = 4)
--    where name = '小明' returning name, teams, color_group, sort_order;
-- ▲
--
-- ▼ 改完檢查組名有沒有打錯（正常是 0 列；打錯不會報錯，只是選那一組時帶不到人）
--   select m.name as 姓名, t as 找不到的組名
--     from public.members m, unnest(m.teams) t
--    where not exists (select 1 from public.member_teams mt where mt.name = t);
-- ▲
--
-- ▼ 停用會議室（之後不能再訂；已經訂好的預約不受影響，要另外處理）
--   update public.rooms set active = false where id = '會客區' returning id, active;
-- ▲

begin;

set local client_encoding = 'UTF8';
set local lock_timeout = '5s';

do $$
begin
    if to_regclass('public.members') is not null
       or to_regclass('public.member_teams') is not null
       or to_regclass('public.rooms') is not null then
        raise exception '停止：名單的表已經建過，這次什麼都沒改';
    end if;
end
$$;

create table public.members (
    id uuid primary key default gen_random_uuid(),
    -- 預約把多位與會者用逗號、頓號、換行隔開存成一串，姓名裡有這些字會被拆成兩個人
    name text not null unique
        constraint members_name_format check (name = btrim(name) and name <> '' and name !~ '[,，、\n\r\t]'),
    aliases text[] not null default '{}',
    teams text[] not null default '{}',
    color_group smallint not null check (color_group between 1 and 7),
    sort_order int not null,
    active boolean not null default true,
    -- 信箱 @ 前面那段，給之後的會議邀請用；網頁讀不到
    email_account text check (email_account ~ '^[A-Za-z0-9._-]+$')
);

create table public.member_teams (
    name text primary key check (name = btrim(name) and name <> ''),
    aliases text[] not null default '{}',
    sort_order int not null
);

create table public.rooms (
    id text primary key check (id = btrim(id) and id <> ''),   -- 就是 bookings.room 存的字
    name_zh text not null,
    name_en text not null,
    color_bar text not null check (color_bar ~ '^#[0-9A-Fa-f]{6}$'),
    color_soft text not null check (color_soft ~ '^#[0-9A-Fa-f]{6}$'),
    color_text text not null check (color_text ~ '^#[0-9A-Fa-f]{6}$'),
    sort_order int not null,
    active boolean not null default true
);

alter table public.members owner to postgres;
alter table public.member_teams owner to postgres;
alter table public.rooms owner to postgres;

comment on table public.members is '同事名單；加人、停用、換組的寫法見 repo docs/ideas/vm-migration/scripts/member-directory.sql 檔頭';
comment on column public.members.name is '建好後不要改（預約存的是文字）；要改名就停用舊的、新增一筆';
comment on column public.members.active is '離職改 false，不刪列';
comment on column public.members.email_account is '信箱 @ 前面那段；網頁的公開金鑰讀不到';
comment on column public.rooms.id is '代號，就是預約裡存的字；建好後不要改';

alter table public.members enable row level security;
alter table public.member_teams enable row level security;
alter table public.rooms enable row level security;
create policy "read members" on public.members for select using (true);
create policy "read teams" on public.member_teams for select using (true);
create policy "read rooms" on public.rooms for select using (true);

-- 地端預設會把新表全部開給網頁金鑰，所以先收回再給。
-- members 逐欄給：整張表的讀取權還在時，只擋單一欄位沒有用。網頁要逐一寫出欄位，不能用 select *。
revoke all on table public.members, public.member_teams, public.rooms from public, anon, authenticated, service_role;
grant select (id, name, aliases, teams, color_group, sort_order, active) on public.members to anon, authenticated;
grant select on table public.member_teams, public.rooms to anon, authenticated;
grant all on table public.members, public.member_teams, public.rooms to service_role;

notify pgrst, 'reload schema';   -- 讓 API 立刻認得新表

commit;
