"use client";

import React, { useEffect, useState } from "react";
import {
  CalendarDays,
  Clock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  ArrowLeft,
  User,
  ArrowUpRight,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { API_BASE } from "@/lib/api";

type Task = {
  id: string;
  name?: string;
  title?: string;
  status?: string;
  due_date?: string;
  project_id?: string;
  project_name?: string;
  assignee_name?: string;
  assigned_to_name?: string;
  priority?: string;
};
type Project = { id: string; name: string; deadline?: string; status?: string };

function daysUntil(date: string) {
  return Math.ceil((new Date(date).getTime() - Date.now()) / 86400000);
}

function formatReadableDate(dateStr: string) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return dt.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatTaskTime(dueDate?: string) {
  if (!dueDate || !dueDate.includes("T")) return null;
  const dt = new Date(dueDate);
  if (Number.isNaN(dt.getTime())) return null;
  const hours = dt.getHours();
  const minutes = dt.getMinutes();
  if (hours === 0 && minutes === 0) return null;
  return dt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
}

function statusBadgeStyle(status?: string) {
  const s = (status || "").toLowerCase();
  if (s.includes("done") || s.includes("complete"))
    return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (s.includes("progress") || s.includes("active"))
    return "bg-indigo-50 text-indigo-700 border-indigo-200";
  if (s.includes("review"))
    return "bg-amber-50 text-amber-700 border-amber-200";
  if (s.includes("hold") || s.includes("block"))
    return "bg-rose-50 text-rose-700 border-rose-200";
  return "bg-gray-50 text-gray-600 border-gray-200";
}

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];

export default function Schedule() {
  const router = useRouter();
  const { user } = useAuth();
  const roleLower = (user?.role || "").toLowerCase();
  const isManager =
    roleLower.includes("manager") ||
    roleLower.includes("administrator") ||
    roleLower.includes("admin") ||
    roleLower.includes("lead");

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDateStr, setSelectedDateStr] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      const token = localStorage.getItem("token");
      if (!token) { router.push("/login"); return; }
      const headers: HeadersInit = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
      try {
        const [projRes, myTasksRes] = await Promise.all([
          fetch(`${API_BASE}/projects`, { headers }).catch(() => null),
          fetch(`${API_BASE}/tasks/my/tasks`, { headers }).catch(() => null),
        ]);

        let allProjects: Project[] = [];
        if (projRes?.ok) {
          const projData = await projRes.json();
          allProjects = projData.projects || projData.data || [];
          setProjects(allProjects);
        }

        let allTasks: Task[] = [];
        if (isManager && allProjects.length > 0) {
          const taskArrays = await Promise.all(
            allProjects.map(async p => {
              const res = await fetch(`${API_BASE}/tasks/project/${p.id}`, { headers }).catch(() => null);
              if (!res || !res.ok) return [];
              const d = await res.json();
              return (d.tasks || d.data || []).map((t: Task) => ({
                ...t,
                project_id: t.project_id || p.id,
                project_name: p.name,
              }));
            })
          );
          allTasks = taskArrays.flat();
        } else if (myTasksRes?.ok) {
          const d = await myTasksRes.json();
          allTasks = (d.tasks || d.data || []).map((t: any) => ({
            ...t,
            project_id: t.project_id || t.project?.id,
            project_name: t.project_name || t.project?.name || "Project",
          }));
        }

        setTasks(allTasks);
      } catch (e) { console.error(e); }
      finally { setLoading(false); }
    };
    load();
  }, [router, isManager]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells = Array.from({ length: firstDay + daysInMonth }, (_, i) => i < firstDay ? null : i - firstDay + 1);

  const toDateStr = (day: number) =>
    `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  const tasksOnDateStr = (dateStr: string) =>
    tasks.filter(t => t.due_date && t.due_date.startsWith(dateStr));

  const projectsOnDateStr = (dateStr: string) =>
    projects.filter(p => p.deadline && p.deadline.startsWith(dateStr));

  const tasksOnDay = (day: number) => tasksOnDateStr(toDateStr(day));
  const projectsOnDay = (day: number) => projectsOnDateStr(toDateStr(day));

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const isToday = (day: number) =>
    day === today.getDate() && month === today.getMonth() && year === today.getFullYear();

  const selectedDayTasks = selectedDateStr ? tasksOnDateStr(selectedDateStr) : [];
  const selectedDayProjects = selectedDateStr ? projectsOnDateStr(selectedDateStr) : [];

  // Upcoming events (next 14 days)
  const upcoming = [
    ...tasks
      .filter(t => t.due_date && daysUntil(t.due_date) >= 0 && daysUntil(t.due_date) <= 14)
      .map(t => ({
        id: t.id,
        type: "task" as const,
        name: t.name || t.title || "Task",
        date: t.due_date!,
        days: daysUntil(t.due_date!),
        project: t.project_name,
        project_id: t.project_id,
        status: t.status,
      })),
    ...projects
      .filter(p => p.deadline && daysUntil(p.deadline) >= 0 && daysUntil(p.deadline) <= 14)
      .map(p => ({
        id: p.id,
        type: "project" as const,
        name: p.name,
        date: p.deadline!,
        days: daysUntil(p.deadline!),
        project: undefined,
        project_id: p.id,
        status: p.status,
      })),
  ].sort((a, b) => a.days - b.days);

  const openTaskItem = (t: { project_id?: string }) => {
    router.push(t.project_id ? `/projects/${t.project_id}` : "/tasks");
  };

  if (loading) return (
    <div className="min-h-[calc(100vh-56px)] flex items-center justify-center">
      <div className="w-8 h-8 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
    </div>
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto space-y-6 sm:space-y-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-indigo-500 mb-1">Timeline</p>
        <h1 className="text-2xl font-bold text-gray-900 tracking-tight">Schedule</h1>
        <p className="text-[13px] text-gray-500 mt-0.5">Click any date on the calendar to view its tasks and deadlines.</p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Calendar */}
        <div className="xl:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          <div className="flex items-center justify-between px-6 py-4 border-b border-gray-50">
            <h2 className="text-sm font-bold text-gray-900">{MONTHS[month]} {year}</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentDate(new Date(year, month - 1, 1))}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors cursor-pointer"
                aria-label="Previous month"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentDate(new Date());
                  setSelectedDateStr(todayStr);
                }}
                className="px-3 py-1 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setCurrentDate(new Date(year, month + 1, 1))}
                className="w-8 h-8 rounded-lg hover:bg-gray-100 flex items-center justify-center text-gray-500 transition-colors cursor-pointer"
                aria-label="Next month"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          <div className="p-3 sm:p-4">
            {/* Day headers */}
            <div className="grid grid-cols-7 mb-2">
              {DAYS.map(d => (
                <div key={d} className="text-center text-[10px] font-bold uppercase tracking-wider text-gray-400 py-1">{d}</div>
              ))}
            </div>

            {/* Calendar cells */}
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {cells.map((day, i) => {
                if (day === null) return <div key={`empty-${i}`} />;
                const dateStr = toDateStr(day);
                const dayTasks = tasksOnDay(day);
                const dayProjects = projectsOnDay(day);
                const hasItems = dayTasks.length > 0 || dayProjects.length > 0;
                const todayCell = isToday(day);
                const isSelected = selectedDateStr === dateStr;
                return (
                  <button
                    type="button"
                    key={day}
                    onClick={() => setSelectedDateStr(isSelected ? null : dateStr)}
                    className={`min-h-[62px] sm:min-h-[76px] w-full text-left p-1.5 rounded-xl transition-all cursor-pointer flex flex-col justify-start focus:outline-none ${
                      todayCell
                        ? `bg-indigo-600 text-white ${isSelected ? "ring-2 ring-indigo-900 ring-offset-2" : "hover:bg-indigo-700"}`
                        : isSelected
                        ? "bg-indigo-100 ring-2 ring-indigo-500"
                        : hasItems
                        ? "bg-indigo-50 hover:bg-indigo-100"
                        : "hover:bg-gray-100/80"
                    }`}
                    aria-label={`${MONTHS[month]} ${day}, ${year} — ${dayTasks.length} tasks, ${dayProjects.length} project deadlines`}
                  >
                    <div className="flex items-center justify-between w-full mb-1">
                      <span className={`text-[11px] font-bold leading-none ${todayCell ? "text-white" : isSelected ? "text-indigo-800" : "text-gray-700"}`}>
                        {day}
                      </span>
                      {hasItems && (
                        <span className={`text-[9px] font-bold px-1 rounded-full leading-tight ${todayCell ? "bg-white/25 text-white" : "bg-indigo-600/10 text-indigo-700"}`}>
                          {dayTasks.length + dayProjects.length}
                        </span>
                      )}
                    </div>
                    {dayTasks.slice(0, 2).map(t => (
                      <div key={t.id} className={`w-full text-[9px] font-medium truncate px-1 py-0.5 rounded mb-0.5 ${todayCell ? "bg-white/20 text-white" : "bg-blue-100 text-blue-700"}`}>
                        {t.name || t.title}
                      </div>
                    ))}
                    {dayProjects.slice(0, 1).map(p => (
                      <div key={p.id} className={`w-full text-[9px] font-medium truncate px-1 py-0.5 rounded ${todayCell ? "bg-white/20 text-white" : "bg-violet-100 text-violet-700"}`}>
                        {p.name}
                      </div>
                    ))}
                    {(dayTasks.length + dayProjects.length) > 3 && (
                      <div className={`text-[9px] font-medium ${todayCell ? "text-white/80" : "text-gray-500"}`}>
                        +{dayTasks.length + dayProjects.length - 3} more
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Panel: Selected Day Details OR Next 14 Days */}
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden flex flex-col">
          {selectedDateStr ? (
            <>
              <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-gray-100 flex-shrink-0 bg-indigo-50/40">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedDateStr(null)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 mb-0.5 cursor-pointer"
                  >
                    <ArrowLeft size={12} /> Back to Next 14 Days
                  </button>
                  <h2 className="text-sm font-bold text-gray-900 truncate">
                    {formatReadableDate(selectedDateStr)}
                  </h2>
                </div>
                <span className="text-xs font-bold text-indigo-700 bg-indigo-100 px-2.5 py-0.5 rounded-full flex-shrink-0">
                  {selectedDayTasks.length + selectedDayProjects.length}
                </span>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-gray-50">
                {selectedDayTasks.length === 0 && selectedDayProjects.length === 0 && (
                  <div className="py-12 px-6 text-center text-gray-400 text-sm">
                    <CalendarDays size={32} className="mx-auto mb-2 text-gray-200" />
                    <p className="font-medium text-gray-500">No tasks or deadlines on this date</p>
                    <p className="text-xs text-gray-400 mt-1">Click another highlighted day to inspect items.</p>
                  </div>
                )}

                {selectedDayProjects.map(p => (
                  <button
                    type="button"
                    key={`proj-${p.id}`}
                    onClick={() => router.push(`/projects/${p.id}`)}
                    className="w-full text-left flex items-start gap-3 px-5 py-4 hover:bg-violet-50/60 transition-colors cursor-pointer group"
                  >
                    <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center flex-shrink-0">
                      <FolderKanban size={14} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[13px] font-semibold text-gray-900 group-hover:text-violet-700 truncate">{p.name}</p>
                        <ArrowUpRight size={13} className="text-gray-300 group-hover:text-violet-600 flex-shrink-0" />
                      </div>
                      <p className="text-[11px] text-violet-600 font-medium mt-0.5">Project Deadline</p>
                      {p.status && (
                        <span className={`inline-block mt-1.5 text-[10px] font-bold px-2 py-0.5 rounded-md border ${statusBadgeStyle(p.status)}`}>
                          {p.status}
                        </span>
                      )}
                    </div>
                  </button>
                ))}

                {selectedDayTasks.map(t => {
                  const timeStr = formatTaskTime(t.due_date);
                  const assignee = t.assignee_name || t.assigned_to_name;
                  return (
                    <button
                      type="button"
                      key={`task-${t.id}`}
                      onClick={() => openTaskItem(t)}
                      className="w-full text-left flex items-start gap-3 px-5 py-4 hover:bg-indigo-50/50 transition-colors cursor-pointer group"
                    >
                      <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-600 flex items-center justify-center flex-shrink-0">
                        <CheckCircle2 size={14} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[13px] font-semibold text-gray-900 group-hover:text-indigo-700 truncate">
                            {t.name || t.title || "Untitled Task"}
                          </p>
                          <ArrowUpRight size={13} className="text-gray-300 group-hover:text-indigo-600 flex-shrink-0" />
                        </div>
                        {t.project_name && (
                          <p className="text-[11px] text-gray-500 mt-0.5 truncate">{t.project_name}</p>
                        )}
                        <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
                          {t.status && (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${statusBadgeStyle(t.status)}`}>
                              {t.status}
                            </span>
                          )}
                          {timeStr && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-md">
                              <Clock size={9} /> {timeStr}
                            </span>
                          )}
                          {assignee && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-gray-500">
                              <User size={9} /> {assignee}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 px-6 py-4 border-b border-gray-50 flex-shrink-0">
                <Clock size={15} className="text-indigo-500" />
                <h2 className="text-sm font-bold text-gray-900">Next 14 Days</h2>
                <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full ml-auto">{upcoming.length}</span>
              </div>
              <div className="flex-1 overflow-y-auto divide-y divide-gray-50">
                {upcoming.length === 0 && (
                  <div className="py-12 text-center text-gray-400 text-sm">
                    <CalendarDays size={32} className="mx-auto mb-2 text-gray-200" />
                    No upcoming deadlines
                  </div>
                )}
                {upcoming.map((item, i) => (
                  <button
                    type="button"
                    key={`${item.type}-${item.id}-${i}`}
                    onClick={() => openTaskItem(item)}
                    className="w-full text-left flex items-start gap-3 px-5 py-4 hover:bg-gray-50/80 transition-colors cursor-pointer group"
                  >
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 ${
                      item.type === "project" ? "bg-violet-100 text-violet-600" : "bg-blue-100 text-blue-600"
                    }`}>
                      {item.type === "project" ? <FolderKanban size={13} /> : <CheckCircle2 size={13} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] font-semibold text-gray-800 group-hover:text-indigo-700 truncate">{item.name}</p>
                      {item.project && <p className="text-[11px] text-gray-400 truncate">{item.project}</p>}
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className={`text-[11px] font-bold ${
                        item.days === 0 ? "text-rose-600" :
                        item.days <= 3 ? "text-amber-600" :
                        "text-gray-400"
                      }`}>
                        {item.days === 0 ? "Today" : `${item.days}d`}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
