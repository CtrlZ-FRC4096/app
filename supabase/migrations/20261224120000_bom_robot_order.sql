-- BOM: student leaders, mentors and admins choose which robot comes first.
-- The BOM page opens on the first robot, and the robot picker, the Task
-- board's BOM system list and the dashboard list them in this order.
--
--   position  Lowest first. Empty for robots nobody has moved, which come
--             after the rest in the order they were added, so a new robot
--             goes at the end. "Make first robot" gives one a position
--             lower than every other.
--
-- Who can change it is the same as renaming a robot: the "Leaders can
-- change robots" policy in ..._bom_student_leaders.sql. This only lets
-- them change this column too.

alter table public.bom_robots add column position integer;

grant update (position) on table public.bom_robots to authenticated;
