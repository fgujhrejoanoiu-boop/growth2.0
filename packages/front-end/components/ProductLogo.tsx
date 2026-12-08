import { Flex } from "@radix-ui/themes";
import Text from "@/ui/Text";

export default function ProductLogo({ light = false }: { light?: boolean }) {
  return (
    <Flex as="span" display="inline-flex" align="center" gap="2">
      <img
        alt=""
        width={28}
        height={28}
        src={
          light ? "/logo/growth-book-logomark-white.svg" : "/logo/Logo-mark.png"
        }
      />
      <Text as="span" size="xl" weight="semibold" whiteSpace="nowrap">
        Growth 2.0
      </Text>
    </Flex>
  );
}
