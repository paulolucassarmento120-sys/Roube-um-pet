-- Allow authenticated game clients to share temporary presence only on the
-- dedicated global leaderboard channel. Room permissions remain unchanged.
create policy roube_pet_global_rank_realtime_read
  on realtime.messages
  for select to authenticated
  using (
    extension = 'presence'
    and (select realtime.topic()) = 'roube-pet:global-rank'
  );

create policy roube_pet_global_rank_realtime_send
  on realtime.messages
  for insert to authenticated
  with check (
    extension = 'presence'
    and (select realtime.topic()) = 'roube-pet:global-rank'
  );
