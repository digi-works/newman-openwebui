-- Round 2 wording (NU-92): "Course scheduling" reads "Scheduler". Labels only; codes, roles and grants are unchanged.
update permissions set module = 'Scheduler' where code in ('scheduling.view', 'scheduling.manage');
update permissions set label = 'See the Scheduler',
  description = 'See the term''s timetable, schedule checks and suggested fixes.' where code = 'scheduling.view';
update permissions set description = 'Generate a draft timetable with the Scheduler. Needs "See the Scheduler" too.' where code = 'scheduling.manage';
