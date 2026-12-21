"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { Modal, Button, Card, Typography } from "antd";
import { DndProvider, useDrag, useDragLayer, useDrop } from "react-dnd/dist/index.js";
import { HTML5Backend } from "react-dnd-html5-backend";
import { DragOutlined, SaveOutlined, CloseOutlined } from "@ant-design/icons";
import { Work_Sans } from "next/font/google";
import { Note } from "@/service/api/notes.api";

const worksans = Work_Sans({ weight: ["400", "500", "600", "700"] });

const { Text } = Typography;

const SCROLL_THRESHOLD = 80;
const MIN_SCROLL_SPEED = 4;
const MAX_SCROLL_SPEED = 24;
const OUTSIDE_SCROLL_SPEED = 32;

const DragAutoScroller: React.FC<{
  containerRef: React.RefObject<HTMLDivElement | null>;
}> = ({ containerRef }) => {
  const isDragging = useDragLayer((monitor) => monitor.isDragging());
  const pointerYRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isDragging) {
      pointerYRef.current = null;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      return;
    }

    const handleDragOver = (e: DragEvent) => {
      // Ignore synthetic (0, 0) coordinates fired by some browsers on drag end/drop
      if (e.clientY > 0 || e.clientX > 0) {
        pointerYRef.current = e.clientY;
      }
    };

    const scrollStep = () => {
      const container = containerRef.current;
      const pointerY = pointerYRef.current;

      if (container && pointerY !== null) {
        const rect = container.getBoundingClientRect();
        const distanceFromTop = pointerY - rect.top;
        const distanceFromBottom = rect.bottom - pointerY;

        if (distanceFromTop < SCROLL_THRESHOLD) {
          const speed =
            distanceFromTop <= 0
              ? OUTSIDE_SCROLL_SPEED
              : Math.round(
                  MIN_SCROLL_SPEED +
                    (1 - distanceFromTop / SCROLL_THRESHOLD) *
                      (MAX_SCROLL_SPEED - MIN_SCROLL_SPEED)
                );
          container.scrollTop -= speed;
        } else if (distanceFromBottom < SCROLL_THRESHOLD) {
          const speed =
            distanceFromBottom <= 0
              ? OUTSIDE_SCROLL_SPEED
              : Math.round(
                  MIN_SCROLL_SPEED +
                    (1 - distanceFromBottom / SCROLL_THRESHOLD) *
                      (MAX_SCROLL_SPEED - MIN_SCROLL_SPEED)
                );
          container.scrollTop += speed;
        }
      }

      rafIdRef.current = requestAnimationFrame(scrollStep);
    };

    window.addEventListener("dragover", handleDragOver, { passive: true });
    rafIdRef.current = requestAnimationFrame(scrollStep);

    return () => {
      window.removeEventListener("dragover", handleDragOver);
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [isDragging, containerRef]);

  return null;
};

interface ReorderNotesModalProps {
  visible: boolean;
  notes: Note[];
  onCancel: () => void;
  onSave: (reorderedNotes: Note[]) => void;
  loading?: boolean;
  subjectName?: string;
  topicName?: string;
}

interface DraggableNoteCardProps {
  note: Note;
  index: number;
  moveNote: (dragId: string, hoverIndex: number) => void;
}

const DraggableNoteCard: React.FC<DraggableNoteCardProps> = ({ note, index, moveNote }) => {
  const ref = useRef<HTMLDivElement>(null);

  const [{ isDragging }, dragRef] = useDrag({
    type: 'note-card',
    item: () => ({ type: 'note-card', id: note.document_id, index }),
    collect: (monitor) => ({
      isDragging: monitor.isDragging(),
    }),
  });

  const [, dropRef] = useDrop({
    accept: 'note-card',
    hover: (item: { id: string; index: number }, monitor) => {
      if (!ref.current) return;
      if (!monitor.isOver({ shallow: true })) return;

      const dragIndex = item.index;
      const hoverIndex = index;

      // Don't replace items with themselves
      if (dragIndex === hoverIndex) {
        return;
      }

      // Determine mouse position
      const clientOffset = monitor.getClientOffset();
      if (!clientOffset) {
        return;
      }

      // Determine rectangle on screen
      const hoverBoundingRect = ref.current.getBoundingClientRect();

      // Get vertical middle
      const hoverMiddleY = (hoverBoundingRect.bottom - hoverBoundingRect.top) / 2;

      // Get pixels to the top
      const hoverClientY = clientOffset.y - hoverBoundingRect.top;

      // Only perform the move when the mouse has crossed half of the items height
      // Dragging downwards
      if (dragIndex < hoverIndex && hoverClientY < hoverMiddleY) {
        return;
      }

      // Dragging upwards
      if (dragIndex > hoverIndex && hoverClientY > hoverMiddleY) {
        return;
      }

      // Time to actually perform the action
      moveNote(item.id, hoverIndex);

      // Mutate the monitor item index to avoid expensive index searches during hover
      item.index = hoverIndex;
    },
  });

  dragRef(dropRef(ref));

  return (
    <div
      ref={ref}
      style={{
        opacity: isDragging ? 0.4 : 1,
        userSelect: 'none',
      }}
    >
      <Card
        size="small"
        style={{
          cursor: 'move',
          border: isDragging ? '1px dashed #1890ff' : '1px solid #d9d9d9',
          borderRadius: '8px',
          marginBottom: '8px',
          backgroundColor: isDragging ? '#e6f4ff' : '#fafafa',
        }}
        styles={{
          body: {
            padding: '12px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
          },
        }}
      >
        <div style={{ flex: 1 }}>
          <Text strong style={{ display: 'block', marginBottom: '4px' }}>
            {note.title}
          </Text>
          <Text type="secondary" style={{ fontSize: '12px' }}>
            {note.pdf_url ? 'PDF' : note.html_url ? 'HTML' : 'No file'}
          </Text>
        </div>
        <DragOutlined style={{ color: '#1890ff', fontSize: '16px' }} />
      </Card>
    </div>
  );
};

const ReorderNotesModal: React.FC<ReorderNotesModalProps> = ({
  visible,
  notes,
  onCancel,
  onSave,
  loading = false,
  subjectName,
  topicName,
}) => {
  const [reorderedNotes, setReorderedNotes] = useState<Note[]>([]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (visible && notes) {
      setReorderedNotes([...notes]);
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = 0;
      }
    }
  }, [visible, notes]);

  const moveNote = useCallback((dragId: string, hoverIndex: number) => {
    setReorderedNotes((prevNotes) => {
      const dragIndex = prevNotes.findIndex((n) => n.document_id === dragId);
      if (
        dragIndex === -1 ||
        dragIndex === hoverIndex ||
        hoverIndex < 0 ||
        hoverIndex >= prevNotes.length
      ) {
        return prevNotes;
      }
      const newItems = [...prevNotes];
      const [dragItem] = newItems.splice(dragIndex, 1);
      newItems.splice(hoverIndex, 0, dragItem);
      return newItems;
    });
  }, []);

  const handleSave = () => {
    if (reorderedNotes.length > 0) {
      onSave(reorderedNotes);
    }
  };

  const getModalTitle = () => {
    if (subjectName && topicName) {
      return `Reorder Notes: ${subjectName} > ${topicName}`;
    } else if (subjectName) {
      return `Reorder Notes: ${subjectName}`;
    }
    return "Reorder Notes";
  };

  return (
    <Modal
      title={
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <DragOutlined style={{ color: '#1890ff' }} />
          <span className={worksans.className}>{getModalTitle()}</span>
        </div>
      }
      open={visible}
      onCancel={onCancel}
      footer={null}
      width={600}
      centered={true}
      styles={{
        body: {
          maxHeight: '75vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: '20px',
        },
      }}
      closeIcon={<CloseOutlined />}
    >
      <DndProvider backend={HTML5Backend}>
        <DragAutoScroller containerRef={scrollContainerRef} />

        <div style={{ marginBottom: '12px', flexShrink: 0 }}>
          <Text type="secondary">
            Drag and drop the notes to reorder them. The order will be saved when you click "Save Order".
          </Text>
        </div>

        <div
          ref={scrollContainerRef}
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            paddingRight: '8px',
          }}
        >
          {reorderedNotes.length === 0 ? (
            <div style={{
              textAlign: 'center',
              padding: '40px',
              color: '#999'
            }}>
              <Text>No notes available to reorder</Text>
            </div>
          ) : (
            <div style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '4px'
            }}>
              {reorderedNotes.map((note, index) => (
                <DraggableNoteCard
                  key={note.document_id}
                  note={note}
                  index={index}
                  moveNote={moveNote}
                />
              ))}
            </div>
          )}
        </div>

        <div style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '12px',
          marginTop: '16px',
          paddingTop: '16px',
          borderTop: '1px solid #f0f0f0',
          flexShrink: 0,
        }}>
          <Button
            onClick={onCancel}
            style={{
              borderColor: '#1E4640',
              color: '#1E4640'
            }}
          >
            Cancel
          </Button>
          <Button
            type="primary"
            onClick={handleSave}
            loading={loading}
            disabled={reorderedNotes.length === 0}
            style={{
              backgroundColor: '#1E4640',
              borderColor: '#1E4640',
              color: '#ffffff'
            }}
          >
            <SaveOutlined />
            Save Order
          </Button>
        </div>
      </DndProvider>
    </Modal>
  );
};

export default ReorderNotesModal;
