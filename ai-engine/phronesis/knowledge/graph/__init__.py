"""His knowledge graph (GraphRAG), kept in Postgres beside the passages: kg_node, kg_edge.

- store: adding nodes and links, with names normalised so one thing is one node
- tables: car makes, models, generations and engines, and garage skills, from the car tables
- extract: parts, symptoms, faults and repairs read out of the passages by a language model
- build: the command that builds or updates the graph (python -m phronesis.knowledge.graph.build)
- retrieve: following links from a question, for him to answer from
"""
