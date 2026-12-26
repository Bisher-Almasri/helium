#pragma once

#include <algorithm>
#include <cstddef>
#include <memory>
#include <new>
#include <utility>
#include <vector>

// Allocates by bumping a pointer through a list of chunks, adding a chunk whenever the current one
// is full. Everything is released at once, and destructors are not run.
class ArenaAllocator final
{
  public:
    explicit ArenaAllocator(const std::size_t chunk_size = 1024 * 1024) : m_chunk_size(chunk_size)
    {
    }

    ArenaAllocator(const ArenaAllocator&) = delete;
    ArenaAllocator& operator=(const ArenaAllocator&) = delete;

    template <typename T> [[nodiscard]] T* alloc()
    {
        void* aligned = std::align(alignof(T), sizeof(T), m_offset, m_remaining);
        if (aligned == nullptr)
        {
            // Leave room for alignment, in case T needs more than new[] guarantees.
            const std::size_t size = std::max(m_chunk_size, sizeof(T) + alignof(T));
            m_chunks.push_back(std::make_unique<std::byte[]>(size));
            m_offset = m_chunks.back().get();
            m_remaining = size;
            aligned = std::align(alignof(T), sizeof(T), m_offset, m_remaining);
        }
        m_offset = static_cast<std::byte*>(aligned) + sizeof(T);
        m_remaining -= sizeof(T);
        return static_cast<T*>(aligned);
    }

    template <typename T, typename... Args> [[nodiscard]] T* emplace(Args&&... args)
    {
        return new (alloc<T>()) T{std::forward<Args>(args)...};
    }

  private:
    std::size_t m_chunk_size;
    std::vector<std::unique_ptr<std::byte[]>> m_chunks;
    void* m_offset = nullptr;
    std::size_t m_remaining = 0;
};
