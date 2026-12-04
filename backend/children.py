"""Tie child processes (the apps' Vite servers) to the API's lifetime.

When the API stops normally it stops its preview servers itself. This covers every
other way it can end (killed, crashed, the terminal closed): the children must not
keep running on their own.

- Windows: each child joins a Job Object that Windows kills when the API process ends.
- Linux: the kernel sends each child SIGTERM when the API process dies.
- macOS: no equivalent; children still share the terminal, so Ctrl+C reaches them.
"""
import ctypes
import os
import signal
import subprocess
import sys

_job = None


def _windows_job():
    from ctypes import wintypes

    class BasicLimits(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                    ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD), ("SchedulingClass", wintypes.DWORD)]

    class ExtendedLimits(ctypes.Structure):
        _fields_ = [("Basic", BasicLimits), ("IoInfo", ctypes.c_uint64 * 6),
                    ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                    ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]

    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateJobObjectW.restype = wintypes.HANDLE
    kernel32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    job = kernel32.CreateJobObjectW(None, None)
    limits = ExtendedLimits()
    limits.Basic.LimitFlags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if not job or not kernel32.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)):  # 9 = extended limits
        raise ctypes.WinError(ctypes.get_last_error())
    # The job's handle is never closed: Windows closes it when this process ends, which kills the job.
    return kernel32, job


def _die_with_parent():  # runs in the child, just before it starts (Linux only)
    ctypes.CDLL("libc.so.6", use_errno=True).prctl(1, signal.SIGTERM)  # 1 = PR_SET_PDEATHSIG


def spawn(args: list[str], cwd) -> subprocess.Popen:
    """Like subprocess.Popen, but the child stops when this process does."""
    global _job
    extra = {"preexec_fn": _die_with_parent} if sys.platform.startswith("linux") else {}
    proc = subprocess.Popen(args, cwd=cwd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **extra)
    if os.name == "nt":
        _job = _job or _windows_job()
        kernel32, job = _job
        kernel32.AssignProcessToJobObject(job, int(proc._handle))  # its own children join too
    return proc
