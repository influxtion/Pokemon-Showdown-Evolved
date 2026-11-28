"""Worker input backpressure tests, using only Python's standard library."""
import asyncio
import importlib.util
import io
import json
from pathlib import Path
import threading
import unittest

spec = importlib.util.spec_from_file_location("worker", Path(__file__).parents[1] / "worker" / "foulplay_worker.py")
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class WorkerInputTests(unittest.IsolatedAsyncioTestCase):
    async def test_scheduled_frame_ack_waits_until_next_read_including_pending_init(self):
        frames = asyncio.Queue()
        events = []
        link = worker.Link(frames, lambda kind, **fields: events.append((kind, fields)),
                           worker.room_pattern("gen9randombattle"), scheduled=True)
        frame = ">battle-gen9randombattle-1\n|init|battle"
        await frames.put((41, frame))
        self.assertEqual(await link.wait_for_battle(), "battle-gen9randombattle-1")
        self.assertEqual(await link.receive_message(), frame)
        self.assertEqual(events, [], "replaying initial frame must retain its CPU reservation")
        pending = asyncio.create_task(link.next_frame())
        await asyncio.sleep(0)
        self.assertEqual(events, [("processed", {"task": 41})])
        self.assertFalse(pending.done(), "worker is now idle, waiting for another granted frame")
        await frames.put((42, ">battle-gen9randombattle-1\n|turn|1"))
        await pending
        await frames.put(None)
        with self.assertRaises(EOFError):
            await link.next_frame()
        self.assertEqual(events[-1], ("processed", {"task": 42}))

    async def test_scheduled_reader_preserves_task_and_rejects_missing_grant(self):
        frames = asyncio.Queue(maxsize=2)
        data = b'{"type":"frame","task":7,"data":"one"}\n{"type":"frame","data":"ungranted"}\n'
        reader = threading.Thread(target=worker.read_stdin,
                                  args=(asyncio.get_running_loop(), frames, io.BytesIO(data), True), daemon=True)
        reader.start()
        self.assertEqual(await asyncio.wait_for(frames.get(), 2), (7, "one"))
        self.assertIsNone(await asyncio.wait_for(frames.get(), 2))
        await asyncio.to_thread(reader.join, 2)

    async def test_slow_engine_bounds_reader_and_preserves_frame_order(self):
        class Input:
            reads = 0

            def readline(self, limit):
                self.reads += 1
                if self.reads > 100:
                    return b""
                return (json.dumps({"type": "frame", "data": str(self.reads)}) + "\n").encode()

        stream = Input()
        frames = asyncio.Queue(maxsize=worker.MAX_QUEUED_FRAMES)
        reader = threading.Thread(target=worker.read_stdin, args=(asyncio.get_running_loop(), frames, stream), daemon=True)
        reader.start()
        for _ in range(100):
            if frames.full():
                break
            await asyncio.sleep(0.01)
        await asyncio.sleep(0.05)
        self.assertTrue(frames.full())
        self.assertLessEqual(stream.reads, worker.MAX_QUEUED_FRAMES + 1)
        received = []
        while True:
            frame = await asyncio.wait_for(frames.get(), 2)
            if frame is None:
                break
            received.append(frame)
        await asyncio.to_thread(reader.join, 2)
        self.assertFalse(reader.is_alive())
        self.assertEqual(received, [str(i) for i in range(1, 101)])

    async def test_invalid_lines_and_stop_do_not_enter_the_queue(self):
        frames = asyncio.Queue(maxsize=2)
        data = b'not json\n{"type":"frame","data":123}\n{"type":"stop"}\n{"type":"frame","data":"late"}\n'
        reader = threading.Thread(target=worker.read_stdin,
                                  args=(asyncio.get_running_loop(), frames, io.BytesIO(data)), daemon=True)
        reader.start()
        self.assertIsNone(await asyncio.wait_for(frames.get(), 2))
        await asyncio.to_thread(reader.join, 2)
        self.assertFalse(reader.is_alive())
        self.assertTrue(frames.empty())

    async def test_oversized_line_stops_input(self):
        frames = asyncio.Queue(maxsize=2)
        reader = threading.Thread(target=worker.read_stdin,
                                  args=(asyncio.get_running_loop(), frames, io.BytesIO(b'x' * (worker.MAX_LINE + 1))), daemon=True)
        reader.start()
        self.assertIsNone(await asyncio.wait_for(frames.get(), 2))
        await asyncio.to_thread(reader.join, 2)
        self.assertFalse(reader.is_alive())


if __name__ == '__main__':
    unittest.main()
