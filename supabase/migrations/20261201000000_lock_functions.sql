-- =====================================================================
-- Segurança: nenhuma função do sistema pode ser chamada sem login.
-- Corrige work_sessions(), que devolvia turnos a chamadas anônimas.
-- =====================================================================

create or replace function public.work_sessions(
  p_start    date,
  p_end      date,
  p_employee uuid default null
)
returns table (
  employee_id    uuid,
  work_date      date,
  site_id        uuid,
  clock_in       timestamptz,
  clock_out      timestamptz,
  break_minutes  numeric,
  worked_minutes numeric,
  is_open        boolean
)
language plpgsql stable security definer set search_path = public
as $$
declare
  v_tz      text := public.company_tz();
  r         record;
  v_emp     uuid;
  v_in      timestamptz;
  v_site    uuid;
  v_bstart  timestamptz;
  v_break   interval;
begin
  -- sem login: nada. Funcionário: só as próprias horas.
  if auth.uid() is null then
    return;
  end if;
  if not public.is_admin() then
    p_employee := auth.uid();
  end if;

  for r in
    -- começa na última ENTRADA antes do período (turno que vem de dias anteriores
    -- não some) e vai até a saída do último turno (mesmo que seja dias depois)
    with bounds as (
      select e.id as emp,
             coalesce((select max(x.punched_at) from public.time_punches x
                        where x.employee_id = e.id and x.punch = 'clock_in'
                          and x.punched_at < (p_start::timestamp at time zone v_tz)),
                      (p_start::timestamp at time zone v_tz)) as from_ts,
             -- até a primeira SAÍDA depois do fim do período (fecha turnos
             -- que terminaram dias depois); sem saída ainda: até agora
             coalesce((select min(x.punched_at) from public.time_punches x
                        where x.employee_id = e.id and x.punch = 'clock_out'
                          and x.punched_at >= ((p_end + 1)::timestamp at time zone v_tz)),
                      'infinity'::timestamptz) as to_ts
        from public.profiles e
       where (p_employee is null or e.id = p_employee)
    )
    select p.*
      from public.time_punches p
      join bounds b on b.emp = p.employee_id
     where (public.is_developer() or not public.is_developer_user(p.employee_id))
       and p.punched_at >= b.from_ts
       and p.punched_at <= b.to_ts
     order by p.employee_id, p.punched_at
  loop
    if v_emp is distinct from r.employee_id then
      -- trocou de funcionário: fecha o turno aberto anterior
      if v_in is not null and (v_in at time zone v_tz)::date <= p_end then
        employee_id := v_emp; work_date := (v_in at time zone v_tz)::date; site_id := v_site;
        clock_in := v_in; clock_out := null;
        break_minutes := round(extract(epoch from v_break
                         + coalesce(now() - v_bstart, interval '0')) / 60, 2);
        worked_minutes := round(extract(epoch from (now() - v_in)) / 60, 2) - break_minutes;
        is_open := true;
        return next;
      end if;
      v_emp := r.employee_id; v_in := null; v_bstart := null; v_break := interval '0';
    end if;

    case r.punch
      when 'clock_in' then
        v_in := r.punched_at; v_site := r.site_id; v_bstart := null; v_break := interval '0';
      when 'break_start' then
        if v_in is not null then v_bstart := r.punched_at; end if;
      when 'break_end' then
        if v_bstart is not null then
          v_break := v_break + (r.punched_at - v_bstart);
          v_bstart := null;
        end if;
      when 'clock_out' then
        if v_in is not null then
          if v_bstart is not null then           -- saiu sem voltar da pausa
            v_break := v_break + (r.punched_at - v_bstart);
          end if;
          if (v_in at time zone v_tz)::date between p_start and p_end then
            employee_id := v_emp; work_date := (v_in at time zone v_tz)::date; site_id := v_site;
            clock_in := v_in; clock_out := r.punched_at;
            break_minutes := round(extract(epoch from v_break) / 60, 2);
            worked_minutes := round(extract(epoch from (r.punched_at - v_in)) / 60, 2) - break_minutes;
            is_open := false;
            return next;
          end if;
          v_in := null; v_bstart := null; v_break := interval '0';
        end if;
    end case;
  end loop;

  -- último funcionário com turno aberto
  if v_in is not null and (v_in at time zone v_tz)::date between p_start and p_end then
    employee_id := v_emp; work_date := (v_in at time zone v_tz)::date; site_id := v_site;
    clock_in := v_in; clock_out := null;
    break_minutes := round(extract(epoch from v_break + coalesce(now() - v_bstart, interval '0')) / 60, 2);
    worked_minutes := round(extract(epoch from (now() - v_in)) / 60, 2) - break_minutes;
    is_open := true;
    return next;
  end if;
end;
$$;

-- último registro: só o próprio funcionário ou administrador
create or replace function public.current_punch(p_employee uuid)
returns public.time_punches
language sql stable security definer set search_path = public
as $$
  select * from public.time_punches
   where employee_id = p_employee
     and (p_employee = auth.uid() or public.is_admin())
   order by punched_at desc
   limit 1;
$$;

create or replace function public.distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable set search_path = public
as $$
  select 2 * 6371000 * asin(sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
         ));
$$;

-- tira o acesso anônimo de TODAS as funções do schema public
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
  end loop;
end;
$$;

-- funções internas (gatilhos e cálculos) não são chamadas pelo app
revoke execute on function public.audit_time_punch() from authenticated;
revoke execute on function public.invoice_after_update() from authenticated;
revoke execute on function public.invoice_items_changed() from authenticated;
revoke execute on function public.invoice_paid_sync() from authenticated;
revoke execute on function public.recalc_invoice(uuid) from authenticated;
revoke execute on function public.current_punch(uuid) from authenticated;
revoke execute on function public.invoice_number_follow() from authenticated;

-- o que o app usa, só para quem está logado
grant execute on function public.is_admin(), public.is_developer(), public.is_developer_user(uuid), public.company_tz(),
  public.punch(public.punch_type, float8, float8, float8), public.work_sessions(date, date, uuid),
  public.payroll_summary(date, date), public.finance_summary(date, date), public.finance_by_category(date, date),
  public.my_sites_today(), public.my_schedule(int), public.open_shifts(), public.update_my_profile(text, text),
  public.pay_employee(uuid, date, date, text, text, numeric, text), public.undo_payroll_payment(uuid),
  public.distance_m(float8, float8, float8, float8)
  to authenticated;

-- funções do servidor (Edge Functions) continuam com o service_role
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
  loop
    execute format('grant execute on function %s to service_role', r.sig);
  end loop;
end;
$$;
